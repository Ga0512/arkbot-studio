param([switch]$LegacyBlender,[switch]$NoWorker,[ValidateRange(1024,65535)][int]$SitePort=3004)
$ErrorActionPreference = 'Stop'
$studioRoot = Split-Path -Parent $PSScriptRoot
$blenderPath = Join-Path (Split-Path -Parent $studioRoot) '.local-tools\blender-4.5.9-windows-x64\blender.exe'
if (-not (Test-Path -LiteralPath $blenderPath)) { throw 'Portable Blender not found. Install Blender and update blenderPath in this script.' }
$runtimePath = Join-Path $studioRoot 'runtime'
New-Item -ItemType Directory -Force -Path $runtimePath | Out-Null
& (Join-Path $PSScriptRoot 'start-blender-broker.ps1') -BlenderPath $blenderPath
$env:BLENDER_PATH=$blenderPath
function Test-RoomstagePort([int]$Port) {
  $client = New-Object System.Net.Sockets.TcpClient
  try { $task = $client.ConnectAsync('127.0.0.1', $Port); return ($task.Wait(400) -and $client.Connected) } catch { return $false } finally { $client.Dispose() }
}
$bootstrapPath = Join-Path $studioRoot 'worker\start-blender.py'
if ($LegacyBlender -and -not (Test-RoomstagePort 9881)) {
$blenderProcess = Start-Process -FilePath $blenderPath -ArgumentList @('--factory-startup', '--python', ('"' + $bootstrapPath + '"')) -WorkingDirectory $studioRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $runtimePath 'blender.stdout.log') -RedirectStandardError (Join-Path $runtimePath 'blender.stderr.log')
Set-Content -LiteralPath (Join-Path $runtimePath 'blender.pid') -Value $blenderProcess.Id
}
$nodePath = (Get-Command node.exe).Source
if (-not (Test-RoomstagePort $SitePort)) {
$devProcess = Start-Process -FilePath $nodePath -ArgumentList @('dev-server.mjs','--local','--port',[string]$SitePort) -WorkingDirectory $studioRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $runtimePath 'dev.stdout.log') -RedirectStandardError (Join-Path $runtimePath 'dev.stderr.log')
Set-Content -LiteralPath (Join-Path $runtimePath 'dev.pid') -Value $devProcess.Id
}
for ($readyAttempt = 0; $readyAttempt -lt 50; $readyAttempt++) {
  if ((Test-Path -LiteralPath (Join-Path $runtimePath 'config.json')) -and (Test-RoomstagePort $SitePort)) { break }
  Start-Sleep -Milliseconds 200
}
if (-not (Test-Path -LiteralPath (Join-Path $runtimePath 'config.json'))) { throw 'The local site did not create its configuration. Check runtime/dev.stderr.log.' }
if (-not (Test-RoomstagePort $SitePort)) { throw 'The local site has not started. Check runtime/dev.stderr.log and try again.' }
$localOrigin = "http://127.0.0.1:$SitePort"
$localGallery = Invoke-RestMethod -Uri ($localOrigin + '/api/gallery') -TimeoutSec 10
if ($localGallery.origin -ne $localOrigin) { throw 'This port is forwarding the hosted site. Use another -SitePort or restart that preview with --local. Existing services were preserved.' }
if ($LegacyBlender -and -not (Test-RoomstagePort 9881)) { throw 'Legacy Blender has not responded. Check runtime/blender.stderr.log and try again.' }
if (-not $NoWorker -and -not (Test-RoomstagePort 9882)) {
$workerProcess = Start-Process -FilePath $nodePath -ArgumentList @('worker/run-local.mjs','--port',[string]$SitePort) -WorkingDirectory $studioRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $runtimePath 'worker.stdout.log') -RedirectStandardError (Join-Path $runtimePath 'worker.stderr.log')
Set-Content -LiteralPath (Join-Path $runtimePath 'worker.pid') -Value $workerProcess.Id
}
Write-Output "Test site: $localOrigin - keep the computer running to process new generations."
Write-Output 'To test with your Pro subscription, also run scripts/start-pro.ps1.'
if ($NoWorker) { Write-Output 'Queue processing was not started (-NoWorker). Existing services were preserved.' }
