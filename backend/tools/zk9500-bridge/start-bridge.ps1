$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { throw 'Node.js not found. Install LTS from https://nodejs.org' }

$log = Join-Path $root 'bridge.log'
if (-not $env:ZK9500_BRIDGE_PORT) { $env:ZK9500_BRIDGE_PORT = '18787' }
$env:ZK9500_BRIDGE_HOST = '127.0.0.1'
if (-not $env:ZK9500_BRIDGE_API_URL) {
  $env:ZK9500_BRIDGE_API_URL = 'https://dragongym.kepsap.com/api/v1'
}
if (-not $env:ZK9500_POC_EXE) {
  $poc = Join-Path $root 'poc\Zk9500Poc.exe'
  if (Test-Path $poc) { $env:ZK9500_POC_EXE = $poc }
}

Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -match 'node' -and $_.CommandLine -match 'zk9500-bridge' -and $_.CommandLine -match 'server\.mjs' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

Start-Sleep -Milliseconds 400
$stamp = [DateTime]::Now.ToString('s')
Add-Content -Path $log -Value "[$stamp] start-bridge port=$($env:ZK9500_BRIDGE_PORT) api=$($env:ZK9500_BRIDGE_API_URL)" -Encoding utf8

$server = Join-Path $root 'server.mjs'
Start-Process -FilePath $node.Source -ArgumentList @("`"$server`"") -WorkingDirectory $root -WindowStyle Hidden
Start-Sleep -Seconds 1

try {
  $health = Invoke-RestMethod -Uri "http://127.0.0.1:$($env:ZK9500_BRIDGE_PORT)/api/health" -TimeoutSec 3
  Write-Host ("ZK9500 bridge OK service={0} pocFound={1}" -f $health.service, $health.pocFound)
} catch {
  Write-Warning ("bridge started but health check failed: {0}" -f $_.Exception.Message)
}
