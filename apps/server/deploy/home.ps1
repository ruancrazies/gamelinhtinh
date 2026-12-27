# Mo game tu may nay cho ban be choi thu: docs/SERVER_RUNBOOK.md, muc "Mo tu may ca nhan".
#   home.ps1          bat game va mo duong dan ra mang; nhan Enter thi dong duong dan va tat game
#   home.ps1 -Local   chi bat game tren may nay (http://localhost:8088), khong mo ra mang
#   home.ps1 -Stop    dong duong dan (neu con) va tat game
param([switch]$Local, [switch]$Stop)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$data = Join-Path (Resolve-Path '..\..\..').Path '.data\cloudflared'
$exe = Join-Path $data 'cloudflared.exe'
$log = Join-Path $data 'tunnel.log'
$pidFile = Join-Path $data 'tunnel.pid'

function Invoke-Compose { & docker compose -f docker-compose.yml -f docker-compose.home.yml @args; if ($LASTEXITCODE -ne 0) { throw "docker compose $args : loi $LASTEXITCODE" } }

# One shard at a time: two of them setting up an empty database together get in each other's way.
function Start-Game {
  Invoke-Compose up -d --no-build --wait hub-1
  Invoke-Compose up -d --no-build --wait
}

function Set-EnvLine([string]$Name, [string]$Value) {
  $lines = @(Get-Content .env | Where-Object { $_ -notmatch "^$Name=" }) + "$Name=$Value"
  [IO.File]::WriteAllText((Join-Path $PSScriptRoot '.env'), ($lines -join "`n") + "`n")
}

function New-Secret {
  $b = New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  -join ($b | ForEach-Object { $_.ToString('x2') })
}

function Close-Tunnel {
  if (-not (Test-Path $pidFile)) { return }
  $p = Get-Process -Id ([int](Get-Content $pidFile)) -ErrorAction SilentlyContinue
  # The number may belong to another program by now.
  if ($p -and $p.Path -eq $exe) { Stop-Process -Id $p.Id -Force }
  Remove-Item $pidFile
}

if (-not (Test-Path .env)) {
  # DOMAIN is not used at home. The passwords stay in this file, which git ignores.
  $lines = 'DOMAIN=localhost', "POSTGRES_PASSWORD=$(New-Secret)", "METRICS_TOKEN=$(New-Secret)", "ADMIN_TOKEN=$(New-Secret)", 'GEMINI_API_KEY=', 'ALLOW_GUESTS=0', 'MAX_PLAYERS=20', 'IMAGE_TAG=latest'
  [IO.File]::WriteAllText((Join-Path $PSScriptRoot '.env'), ($lines -join "`n") + "`n")
}

Close-Tunnel
if ($Stop) { Invoke-Compose stop; return }

if ($Local) {
  Set-EnvLine PUBLIC_HOST 'localhost'
  Set-EnvLine PUBLIC_WS 'ws://localhost:8088'
  Start-Game
  Write-Host 'Game chay tren may nay: http://localhost:8088'
  return
}

if (-not (Test-Path $exe)) { throw "Thieu $exe (tai tu https://github.com/cloudflare/cloudflared/releases)" }
Remove-Item $log -ErrorAction SilentlyContinue
$tunnel = Start-Process $exe -ArgumentList 'tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:8088', '--logfile', "`"$log`"" -WindowStyle Hidden -PassThru
Set-Content $pidFile $tunnel.Id
try {
  $address = $null
  for ($i = 0; $i -lt 60 -and -not $address; $i++) {
    Start-Sleep -Milliseconds 500
    if ($tunnel.HasExited) { throw "Duong ham tat ngay, xem $log" }
    if (Test-Path $log) { $address = [regex]::Match((Get-Content $log -Raw), 'https://[a-z0-9]+(-[a-z0-9]+)+\.trycloudflare\.com').Value }
  }
  if (-not $address) { throw "Khong xin duoc duong dan, xem $log" }
  # The shards tell players where to connect, so they must know the address before anyone comes in.
  $name = $address.Substring(8)
  Set-EnvLine PUBLIC_HOST $name
  Set-EnvLine PUBLIC_WS "wss://$name"
  Start-Game
  Write-Host "`nGui duong dan nay cho moi nguoi: $address`n"
  $null = Read-Host 'Nhan Enter de dong duong dan va tat game'
}
finally {
  Close-Tunnel
  Invoke-Compose stop
}
