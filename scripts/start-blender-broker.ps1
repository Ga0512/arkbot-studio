param([string]$BlenderPath = '')
$ErrorActionPreference='Stop'
$launcherRoot=Split-Path -Parent $PSScriptRoot
$launcherDirectory=Join-Path $launcherRoot 'runtime\blender-broker'
New-Item -ItemType Directory -Force -Path $launcherDirectory | Out-Null
$launcherHealthy=$false
try { $launcherHealth=Get-Content -Raw -LiteralPath (Join-Path $launcherDirectory 'health.json') | ConvertFrom-Json;$launcherProcess=Get-Process -Id $launcherHealth.pid -ErrorAction Stop;$launcherAge=([DateTime]::UtcNow-[DateTime]::Parse($launcherHealth.lastSeen).ToUniversalTime()).TotalSeconds;$launcherHealthy=$launcherHealth.protocol -eq 1 -and $launcherAge -ge 0 -and $launcherAge -lt 10 -and $launcherProcess.Path -eq (Get-Process -Id $PID).Path } catch {}
if (-not $launcherHealthy) {
  Remove-Item -LiteralPath (Join-Path $launcherDirectory 'stop') -Force -ErrorAction SilentlyContinue
  $launcherRandom=New-Object byte[] 32;$launcherRng=[System.Security.Cryptography.RandomNumberGenerator]::Create();try{$launcherRng.GetBytes($launcherRandom)}finally{$launcherRng.Dispose()}
  [System.IO.File]::WriteAllText((Join-Path $launcherDirectory 'capability'),[Convert]::ToBase64String($launcherRandom))
  $launcherShell=(Get-Process -Id $PID).Path
  $launcherArgs=@('-NoProfile','-File',('"'+(Join-Path $PSScriptRoot 'blender-launch-broker.ps1')+'"'))
  if ($BlenderPath) { $launcherArgs+=@('-BlenderPath',('"'+$BlenderPath+'"')) }
  $launcherChild=Start-Process -FilePath $launcherShell -ArgumentList $launcherArgs -WorkingDirectory $launcherRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $launcherDirectory 'broker.stdout.log') -RedirectStandardError (Join-Path $launcherDirectory 'broker.stderr.log')
  for($launcherAttempt=0;$launcherAttempt -lt 60;$launcherAttempt++) { try { $launcherHealth=Get-Content -Raw -LiteralPath (Join-Path $launcherDirectory 'health.json') | ConvertFrom-Json;if($launcherHealth.pid -eq $launcherChild.Id){$launcherHealthy=$true;break} } catch {};Start-Sleep -Milliseconds 200 }
  if(-not $launcherHealthy){throw 'The private Blender launcher did not start. Check runtime/blender-broker/broker.stderr.log.'}
}
$env:ARKBOT_BLENDER_BROKER_DIR=$launcherDirectory
Write-Output 'Private Blender launcher ready. Only fixed per-job Blender start/stop requests are accepted.'
