$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = 'powershell.exe'
  $psi.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`""
  $psi.Verb = 'runas'
  try {
    [Diagnostics.Process]::Start($psi) | Out-Null
  } catch {
    Write-Host 'UAC elevation required to install ZK9500 bridge'
  }
  exit
}

$defaultApi = 'https://dragongym.kepsap.com/api/v1'
$api = Read-Host "Fitness API base (Enter = $defaultApi)"
if ([string]::IsNullOrWhiteSpace($api)) { $api = $defaultApi }
$api = $api.Trim().TrimEnd('/')

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  throw 'Node.js not found. Install LTS from https://nodejs.org then rerun install.'
}

$poc = Join-Path $root 'poc\Zk9500Poc.exe'
if (-not (Test-Path $poc)) {
  throw "Missing $poc"
}

[Environment]::SetEnvironmentVariable('ZK9500_BRIDGE_API_URL', $api, 'Machine')
[Environment]::SetEnvironmentVariable('ZK9500_BRIDGE_PORT', '18787', 'Machine')
[Environment]::SetEnvironmentVariable('ZK9500_POC_EXE', $poc, 'Machine')
try {
  [Environment]::SetEnvironmentVariable('ZK9500_BRIDGE_API_URL', $api, 'User')
  [Environment]::SetEnvironmentVariable('ZK9500_BRIDGE_PORT', '18787', 'User')
  [Environment]::SetEnvironmentVariable('ZK9500_POC_EXE', $poc, 'User')
} catch {}

$env:ZK9500_BRIDGE_API_URL = $api
$env:ZK9500_BRIDGE_PORT = '18787'
$env:ZK9500_POC_EXE = $poc

$taskName = 'FitnessZk9500Bridge'
$startScript = Join-Path $root 'start-bridge.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$startScript`""
$trigger = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
$principalTask = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principalTask -Force | Out-Null

& $startScript

Write-Host ''
Write-Host 'ZK9500 bridge installed'
Write-Host '  health: http://127.0.0.1:18787/api/health'
Write-Host "  api:    $api"
Write-Host 'Open https://dragongym.kepsap.com/fingerprints/enrollment and scan'
Write-Host 'Press Enter to close...'
[void][Console]::ReadLine()
