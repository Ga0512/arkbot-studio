param(
  [int]$Port = 4571,
  [string]$CodexPath = "$env:LOCALAPPDATA\Programs\OpenAI\Codex\bin\codex.exe",
  [switch]$ProbeOnly
)
$ErrorActionPreference = 'Stop'
$proProbeOnlyRequested = $ProbeOnly.IsPresent
$proRoot = Split-Path -Parent $PSScriptRoot
$proRuntime = Join-Path $proRoot 'runtime'
$proTokenFile = Join-Path $proRuntime 'pro.capability'
$proPidFile = Join-Path $proRuntime 'pro.pid'
$proEndpoint = "ws://127.0.0.1:$Port"
if ($Port -lt 1024 -or $Port -gt 65535) { throw 'Use a local port between 1024 and 65535.' }
if (!(Test-Path -LiteralPath $CodexPath -PathType Leaf)) { throw "Codex executable not found: $CodexPath" }
New-Item -ItemType Directory -Force -Path $proRuntime,(Join-Path $proRuntime 'jobs') | Out-Null
$proClient = New-Object System.Net.Sockets.TcpClient
try { $proConnect = $proClient.ConnectAsync('127.0.0.1', $Port); if ($proConnect.Wait(400) -and $proClient.Connected) { $ProbeOnly = $true; Write-Host 'Reusing the running local Codex connector.' } } catch {} finally { $proClient.Dispose() }
if (!$ProbeOnly) {
  $proConnection = Get-NetTCPConnection -LocalAddress '127.0.0.1' -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  if ($proConnection) { throw "Port $Port is already in use. Stop the previous local Pro launcher before restarting." }
  $proRandom = New-Object byte[] 32
  $proRng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $proRng.GetBytes($proRandom) } finally { $proRng.Dispose() }
  [System.IO.File]::WriteAllText($proTokenFile, [Convert]::ToBase64String($proRandom))
  # This token is only a new local socket capability, never a ChatGPT credential.
  # The existing Codex session remains owned and refreshed by Codex itself.
  $proArgs = @('app-server','--listen',$proEndpoint,'--ws-auth','capability-token','--ws-token-file',('"' + $proTokenFile + '"'))
  $proProcess = Start-Process -FilePath $CodexPath -ArgumentList $proArgs -WorkingDirectory $proRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $proRuntime 'pro.stdout.log') -RedirectStandardError (Join-Path $proRuntime 'pro.stderr.log') -PassThru
  $proProcess.Id | Set-Content -LiteralPath $proPidFile
  $proReady = $false
  for ($proAttempt = 0; $proAttempt -lt 60; $proAttempt++) {
    $proProcess.Refresh()
    if ($proProcess.HasExited) { throw "Codex app-server exited ($($proProcess.ExitCode)). See runtime/pro.stderr.log. Managed environments may deny Codex writes to its own state directory; run this launcher from your regular local PowerShell session." }
    try { $proHealth = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$Port/readyz" -TimeoutSec 1; if ($proHealth.StatusCode -eq 200) { $proReady = $true; break } } catch {}
    Start-Sleep -Milliseconds 250
  }
  if (!$proReady) { throw 'Local Codex did not become ready. See runtime/pro.stderr.log.' }
  Write-Host "Local Codex started (PID $($proProcess.Id)); bound only to 127.0.0.1:$Port."
}
$env:PRO_CODEX_ENDPOINT = $proEndpoint
$env:PRO_CODEX_TOKEN_FILE = $proTokenFile
@{ endpoint = $proEndpoint; tokenFile = $proTokenFile } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $proRuntime 'pro-connection.json') -Encoding UTF8
Push-Location $proRoot
try {
  & node worker/pro-client.mjs --probe
  if ($LASTEXITCODE -ne 0) { throw 'Local Pro account probe failed. No API-key fallback was attempted.' }
} finally { Pop-Location }
Write-Host 'Private owner test ready. Keep the website bound to localhost and use only your own photos.'
if (-not $proProbeOnlyRequested) { & (Join-Path $PSScriptRoot 'start-local.ps1') }
Write-Host 'For a new terminal: set PRO_CODEX_ENDPOINT and PRO_CODEX_TOKEN_FILE to these local launcher values.'
Write-Host 'To stop this launcher later: Stop-Process -Id (Get-Content runtime/pro.pid)'
