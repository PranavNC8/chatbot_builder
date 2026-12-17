$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $RootDir

function New-HexSecret([int]$Bytes) {
    $buf = New-Object byte[] $Bytes
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($buf)
    return ($buf | ForEach-Object { $_.ToString("x2") }) -join ""
}

function New-FernetKey {
    $buf = New-Object byte[] 32
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($buf)
    $b64 = [Convert]::ToBase64String($buf)
    return $b64.Replace("+", "-").Replace("/", "_")
}

if (-not (Test-Path ".env")) {
    Write-Host "Creating .env from .env.example with freshly generated secrets..."
    Copy-Item ".env.example" ".env"

    $pgPass = New-HexSecret 16
    $jwtKey = New-HexSecret 32
    $fernetKey = New-FernetKey
    $ipSalt = New-HexSecret 16

    $content = Get-Content ".env" -Raw
    $content = $content -replace "(?m)^(POSTGRES_PASSWORD=)\r?$", "`${1}$pgPass"
    $content = $content -replace "(?m)^(JWT_SECRET_KEY=)\r?$", "`${1}$jwtKey"
    $content = $content -replace "(?m)^(FERNET_ENCRYPTION_KEY=)\r?$", "`${1}$fernetKey"
    $content = $content -replace "(?m)^(LOG_IP_SALT=)\r?$", "`${1}$ipSalt"
    Set-Content ".env" $content -NoNewline
}

$appPort = "80"
foreach ($line in Get-Content ".env") {
    if ($line -match "^APP_PORT=(.+)$") {
        $appPort = $Matches[1].Trim()
    }
}

Write-Host "Building and starting Chatbot Builder Studio..."
docker compose up -d --build

Write-Host ""
Write-Host "=========================================================="
Write-Host " Chatbot Builder Studio is running!"
if ($appPort -eq "80") {
    Write-Host "  Local URL: http://localhost"
} else {
    Write-Host "  Local URL: http://localhost:$appPort"
}
Write-Host "=========================================================="

