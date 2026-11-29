param([string[]]$Images, [string]$Resume)
$ErrorActionPreference = 'Stop'
$previousFalKey = $env:FAL_KEY
$projectRoot = Split-Path -Parent $PSScriptRoot
try {
    if (-not $env:FAL_KEY) {
        Write-Host 'Create a fal.ai key at https://fal.ai/dashboard/keys. The API uses fal.ai credits.'
        $secureFalKey = Read-Host 'fal.ai API key (hidden)' -AsSecureString
        $keyPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureFalKey)
        try { $env:FAL_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($keyPointer) }
        finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($keyPointer); $secureFalKey.Dispose() }
    }
    $scriptPath = Join-Path $PSScriptRoot 'test-vggt.mjs'
    if ($Resume) { & node $scriptPath --resume $Resume }
    elseif ($Images) { & node $scriptPath @Images }
    else { & node $scriptPath }
    if ($LASTEXITCODE -ne 0) { throw 'VGGT test did not finish. Read the fal.ai error above. Use -Resume only when a request ID was accepted and saved.' }
} finally { $env:FAL_KEY = $previousFalKey }
