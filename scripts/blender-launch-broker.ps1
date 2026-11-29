param([string]$BlenderPath = '')
$ErrorActionPreference = 'Stop'
$brokerRoot = [System.IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
$brokerDirectory = Join-Path $brokerRoot 'runtime\blender-broker'
$brokerJobs = [System.IO.Path]::GetFullPath((Join-Path $brokerRoot 'runtime\jobs'))
$brokerBootstrap = Join-Path $brokerRoot 'worker\start-astra-blender.py'
if (-not $BlenderPath) { $BlenderPath = Join-Path (Split-Path -Parent $brokerRoot) '.local-tools\blender-4.5.9-windows-x64\blender.exe' }
$BlenderPath = [System.IO.Path]::GetFullPath($BlenderPath)
if (-not (Test-Path -LiteralPath $BlenderPath -PathType Leaf) -or [System.IO.Path]::GetFileName($BlenderPath) -ne 'blender.exe') { throw 'A trusted Blender executable is required.' }
if (-not (Test-Path -LiteralPath $brokerBootstrap -PathType Leaf)) { throw 'The fixed Blender MCP bootstrap is missing.' }
New-Item -ItemType Directory -Force -Path $brokerDirectory,(Join-Path $brokerDirectory 'requests'),(Join-Path $brokerDirectory 'responses'),$brokerJobs | Out-Null
$brokerToken = [System.IO.File]::ReadAllText((Join-Path $brokerDirectory 'capability')).Trim()
$brokerOwned = @{}
$brokerLogs = @{}
$brokerStarted = [DateTime]::UtcNow.ToString('o')
function Write-BrokerJson([string]$Target, $Value) {
  $brokerTemp = $Target + '.tmp'
  [System.IO.File]::WriteAllText($brokerTemp, ($Value | ConvertTo-Json -Depth 8 -Compress))
  Move-Item -LiteralPath $brokerTemp -Destination $Target -Force
}
function Test-BrokerPort([int]$Port) {
  $brokerSocket = New-Object System.Net.Sockets.TcpClient
  try { $brokerConnection = $brokerSocket.ConnectAsync('127.0.0.1', $Port); return ($brokerConnection.Wait(200) -and $brokerSocket.Connected) } catch { return $false } finally { $brokerSocket.Dispose() }
}
function Write-BrokerHeartbeat {
  Write-BrokerJson (Join-Path $brokerDirectory 'health.json') @{protocol=1;pid=$PID;startedAt=$brokerStarted;lastSeen=[DateTime]::UtcNow.ToString('o');privateOnly=$true}
}
function Stop-BrokerOwned($Entry) {
  $brokerProcess = Get-Process -Id $Entry.pid -ErrorAction SilentlyContinue
  if ($brokerProcess -and $brokerProcess.ProcessName -eq 'blender' -and $brokerProcess.Path -eq $BlenderPath -and $brokerProcess.StartTime.ToUniversalTime().Ticks -eq $Entry.startTicks) { Stop-Process -Id $Entry.pid -ErrorAction Stop; $brokerProcess.WaitForExit(5000) | Out-Null }
  if ($brokerLogs.ContainsKey($Entry.handleId)) {
    $brokerLog = $brokerLogs[$Entry.handleId]
    foreach ($brokerTask in @($brokerLog.stdoutTask,$brokerLog.stderrTask)) { if ($brokerTask) { try { $brokerTask.Wait(5000) | Out-Null } catch {} } }
    foreach ($brokerDisposable in @($brokerLog.stdout,$brokerLog.stderr,$brokerLog.process)) { if ($brokerDisposable) { $brokerDisposable.Dispose() } }
    $brokerLogs.Remove($Entry.handleId)
  }
  [System.IO.File]::Delete((Join-Path $Entry.jobDir 'blender-broker-owner.json'))
}
try {
  while (-not (Test-Path -LiteralPath (Join-Path $brokerDirectory 'stop'))) {
    Write-BrokerHeartbeat
    foreach ($brokerFile in Get-ChildItem -LiteralPath (Join-Path $brokerDirectory 'requests') -Filter '*.json' -File) {
      $brokerId = [System.IO.Path]::GetFileNameWithoutExtension($brokerFile.Name)
      if ($brokerId -notmatch '^[a-f0-9-]{36}$') { continue }
      $brokerReply = @{id=$brokerId;ok=$false;error='Invalid broker request.'}
      try {
        if ($brokerFile.Length -gt 4096) { throw 'Broker request is too large.' }
        # Directory enumeration is a snapshot; timed-out clients may withdraw a request.
        try { $brokerRequestText = [System.IO.File]::ReadAllText($brokerFile.FullName) } catch [System.IO.FileNotFoundException] { continue }
        $brokerRequest = $brokerRequestText | ConvertFrom-Json
        if ($brokerRequest.id -ne $brokerId -or $brokerRequest.token -cne $brokerToken) { throw 'Unauthorized local broker request.' }
        if ($brokerRequest.action -eq 'start') {
          if (@($brokerRequest.PSObject.Properties.Name | Where-Object { $_ -notin @('id','token','action','jobDir','port') }).Count) { throw 'Only the fixed Blender launch is supported.' }
          $brokerJobPath = [System.IO.Path]::GetFullPath([string]$brokerRequest.jobDir)
          if (-not $brokerJobPath.StartsWith($brokerJobs + [System.IO.Path]::DirectorySeparatorChar,[System.StringComparison]::OrdinalIgnoreCase) -or $brokerJobPath -match '["`\r\n]' -or -not (Test-Path -LiteralPath $brokerJobPath -PathType Container)) { throw 'A private runtime/jobs directory is required.' }
          for ($brokerAncestor = Get-Item -LiteralPath $brokerJobPath; $brokerAncestor.FullName -ne $brokerJobs; $brokerAncestor = $brokerAncestor.Parent) {
            if (-not $brokerAncestor -or ($brokerAncestor.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) { throw 'Linked job directories are not allowed.' }
          }
          $brokerPort = [int]$brokerRequest.port
          if ($brokerPort -lt 1024 -or $brokerPort -gt 65535 -or (Test-BrokerPort $brokerPort)) { throw 'The requested loopback port is unavailable.' }
          if (@($brokerOwned.Values | Where-Object { $_.jobDir -eq $brokerJobPath }).Count) { throw 'This private job already owns a Blender process.' }
          $brokerPriorFile=Join-Path $brokerJobPath 'blender-broker-owner.json'
          if(Test-Path -LiteralPath $brokerPriorFile){$brokerPrior=Get-Content -Raw -LiteralPath $brokerPriorFile | ConvertFrom-Json;$brokerPriorProcess=Get-Process -Id $brokerPrior.pid -ErrorAction SilentlyContinue;if($brokerPriorProcess -and $brokerPriorProcess.Path -eq $BlenderPath -and $brokerPriorProcess.StartTime.ToUniversalTime().Ticks -eq $brokerPrior.startTicks){throw 'An earlier dedicated Blender still owns this job. Resolve it before restarting.'}}
          # Set a dedicated child environment without changing this PowerShell process.
          $brokerStart = New-Object System.Diagnostics.ProcessStartInfo
          $brokerStart.FileName=$BlenderPath
          $brokerStart.Arguments='--background --factory-startup --python "'+$brokerBootstrap+'" -- "'+$brokerJobPath+'" '+$brokerPort
          $brokerStart.WorkingDirectory=$brokerRoot
          $brokerStart.UseShellExecute=$false
          $brokerStart.CreateNoWindow=$true
          $brokerStart.WindowStyle=[System.Diagnostics.ProcessWindowStyle]::Hidden
          $brokerStart.RedirectStandardOutput=$true
          $brokerStart.RedirectStandardError=$true
          $brokerStart.EnvironmentVariables.Clear()
          foreach ($brokerName in @('PATH','SystemRoot','WINDIR','COMSPEC','PATHEXT','TEMP','TMP','BLENDER_MCP_ADDON','ARKBOT_REFERENCE_DEPS_DIR')) {
            $brokerValue=[System.Environment]::GetEnvironmentVariable($brokerName,'Process')
            if ($null -ne $brokerValue) { $brokerStart.EnvironmentVariables[$brokerName]=$brokerValue }
          }
          $brokerChildHome=Join-Path $brokerJobPath '_blender_home'
          $brokerStart.EnvironmentVariables['HOME']=$brokerChildHome
          $brokerStart.EnvironmentVariables['USERPROFILE']=$brokerChildHome
          $brokerStart.EnvironmentVariables['BLENDER_USER_CONFIG']=Join-Path $brokerChildHome 'config'
          $brokerStart.EnvironmentVariables['BLENDER_USER_SCRIPTS']=Join-Path $brokerChildHome 'scripts'
          $brokerStart.EnvironmentVariables['BLENDERMCP_NO_UPDATE_CHECK']='1'
          New-Item -ItemType Directory -Force -Path $brokerChildHome | Out-Null
          $brokerChild=New-Object System.Diagnostics.Process
          $brokerChild.StartInfo=$brokerStart
          $brokerLog=@{process=$brokerChild;stdout=$null;stderr=$null;stdoutTask=$null;stderrTask=$null}
          try {
            $brokerLog.stdout=[System.IO.File]::Open((Join-Path $brokerJobPath 'blender.broker.stdout.log'),[System.IO.FileMode]::Create,[System.IO.FileAccess]::Write,[System.IO.FileShare]::Read)
            $brokerLog.stderr=[System.IO.File]::Open((Join-Path $brokerJobPath 'blender.broker.stderr.log'),[System.IO.FileMode]::Create,[System.IO.FileAccess]::Write,[System.IO.FileShare]::Read)
            if (-not $brokerChild.Start()) { throw 'Dedicated Blender could not start.' }
            $brokerHandle = @{handleId=$brokerId;pid=$brokerChild.Id;startTicks=$brokerChild.StartTime.ToUniversalTime().Ticks;jobDir=$brokerJobPath;port=$brokerPort}
            $brokerOwned[$brokerId]=$brokerHandle
            $brokerLogs[$brokerId]=$brokerLog
            $brokerLog.stdoutTask=$brokerChild.StandardOutput.BaseStream.CopyToAsync($brokerLog.stdout)
            $brokerLog.stderrTask=$brokerChild.StandardError.BaseStream.CopyToAsync($brokerLog.stderr)
            Write-BrokerJson $brokerPriorFile $brokerHandle
            $brokerReady=$false
            for ($brokerAttempt=0;$brokerAttempt -lt 120;$brokerAttempt++) {
              Write-BrokerHeartbeat
              $brokerChild.Refresh();if ($brokerChild.HasExited) { throw 'Dedicated Blender stopped during startup.' }
              if (Test-BrokerPort $brokerPort) { $brokerReady=$true;break };Start-Sleep -Milliseconds 250
            }
            if (-not $brokerReady) { throw 'Dedicated Blender startup timed out.' }
            $brokerReply=@{id=$brokerId;ok=$true;pid=$brokerChild.Id;port=$brokerPort;handleId=$brokerId}
          } catch {
            if ($brokerOwned.ContainsKey($brokerId)) { Stop-BrokerOwned $brokerOwned[$brokerId];$brokerOwned.Remove($brokerId) }
            else { foreach ($brokerDisposable in @($brokerLog.stdout,$brokerLog.stderr,$brokerChild)) { if ($brokerDisposable) { $brokerDisposable.Dispose() } } }
            throw
          }
        } elseif ($brokerRequest.action -eq 'stop') {
          if (@($brokerRequest.PSObject.Properties.Name | Where-Object { $_ -notin @('id','token','action','handleId') }).Count -or $brokerRequest.handleId -notmatch '^[a-f0-9-]{36}$' -or -not $brokerOwned.ContainsKey([string]$brokerRequest.handleId)) { throw 'This broker does not own that process.' }
          Stop-BrokerOwned $brokerOwned[[string]$brokerRequest.handleId];$brokerOwned.Remove([string]$brokerRequest.handleId)
          $brokerReply=@{id=$brokerId;ok=$true}
        } else { throw 'Only fixed start/stop operations are supported.' }
      } catch { $brokerReply=@{id=$brokerId;ok=$false;error=$_.Exception.Message} }
      Write-BrokerJson (Join-Path $brokerDirectory ('responses\'+$brokerId+'.json')) $brokerReply
      # The client removes its request after reading the response or timing out.
      # File.Delete is idempotent when that concurrent cleanup already won.
      [System.IO.File]::Delete($brokerFile.FullName)
    }
    Start-Sleep -Milliseconds 150
  }
} finally {
  foreach ($brokerHandle in $brokerOwned.Values) { try { Stop-BrokerOwned $brokerHandle } catch {} }
  [System.IO.File]::Delete((Join-Path $brokerDirectory 'health.json'))
}
