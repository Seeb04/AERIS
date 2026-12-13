$ErrorActionPreference = 'Stop'

$mongod = 'C:\Program Files\MongoDB\Server\9.0\bin\mongod.exe'
if (-not (Test-Path $mongod)) {
  throw "mongod.exe was not found at $mongod"
}

$data = Join-Path $env:LOCALAPPDATA 'AERIS\mongo-data'
$log = Join-Path $env:LOCALAPPDATA 'AERIS\mongod.log'
New-Item -ItemType Directory -Force -Path (Split-Path $log) | Out-Null
New-Item -ItemType Directory -Force -Path $data | Out-Null

$existing = Get-NetTCPConnection -State Listen -LocalPort 27018 -ErrorAction SilentlyContinue
if ($existing) {
  Write-Host "[aeris] MongoDB already listening on 27018 (PID $($existing.OwningProcess))"
} else {
  $process = Start-Process -FilePath $mongod -ArgumentList @(
    '--dbpath', $data,
    '--logpath', $log,
    '--port', '27018',
    '--replSet', 'rs0',
    '--bind_ip', '127.0.0.1'
  ) -WindowStyle Hidden -PassThru
  Write-Host "[aeris] started MongoDB PID $($process.Id)"
  Start-Sleep -Seconds 2
}

Push-Location (Join-Path $PSScriptRoot '..\backend')
try {
  node scripts/ensure-local-replica.js
} finally {
  Pop-Location
}

Write-Host "[aeris] data directory: $data"
Write-Host "[aeris] log file: $log"
Write-Host "[aeris] connection: mongodb://127.0.0.1:27018/aeris_demo?replicaSet=rs0"
