$ErrorActionPreference = 'Stop'

$connection = Get-NetTCPConnection -State Listen -LocalPort 27018 -ErrorAction SilentlyContinue
if (-not $connection) {
  Write-Host '[aeris] MongoDB is not listening on port 27018'
  exit 0
}

Stop-Process -Id $connection.OwningProcess -Force
Write-Host "[aeris] stopped MongoDB PID $($connection.OwningProcess)"
