param([string]$Resume)
$ErrorActionPreference = 'Stop'
$studioRoot = Split-Path -Parent $PSScriptRoot
$secretHfToken = $null
$tokenPointer = [IntPtr]::Zero
$plainHfToken = $null
try {
    Write-Host 'ArkBot geometry test: official Hugging Face cloud demos, using your account quota.'
    Write-Host 'Create a Read token at https://huggingface.co/settings/tokens. Do not paste it into chat.'
    $secretHfToken = Read-Host 'Hugging Face token (hidden)' -AsSecureString
    $tokenPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secretHfToken)
    $plainHfToken = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPointer)
    $nodeArguments = @((Join-Path $PSScriptRoot 'test-hybrid-cloud.mjs'), '--token-stdin')
    if ($Resume) { $nodeArguments += @('--resume', $Resume) }
    Push-Location -LiteralPath $studioRoot
    try {
        @{token=$plainHfToken} | ConvertTo-Json -Compress | & node @nodeArguments
        if ($LASTEXITCODE -ne 0) { throw 'The cloud test stopped. Read the status above; resume an accepted request rather than submitting it again.' }
    } finally { Pop-Location }
} finally {
    $plainHfToken = $null
    if ($tokenPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPointer) }
    if ($secretHfToken) { $secretHfToken.Dispose() }
}
