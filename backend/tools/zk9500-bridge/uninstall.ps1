$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -match 'node(\.exe)?' -and $_.CommandLine -match 'zk9500-bridge\\server\.mjs|zk9500-bridge/server\.mjs' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

Unregister-ScheduledTask -TaskName 'FitnessZk9500Bridge' -Confirm:$false -ErrorAction SilentlyContinue

foreach ($scope in @('User', 'Machine')) {
  try {
    [Environment]::SetEnvironmentVariable('ZK9500_BRIDGE_API_URL', $null, $scope)
    [Environment]::SetEnvironmentVariable('ZK9500_BRIDGE_PORT', $null, $scope)
    [Environment]::SetEnvironmentVariable('ZK9500_POC_EXE', $null, $scope)
  } catch {}
}

Write-Host 'ถอน ZK9500 bridge แล้ว'
