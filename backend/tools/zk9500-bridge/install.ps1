$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

function Find-NodeExe {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd -and $cmd.Source) { return $cmd.Source }
  $candidates = @(
    (Join-Path $env:ProgramFiles 'nodejs\node.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'nodejs\node.exe'),
    (Join-Path $env:LOCALAPPDATA 'Programs\node\node.exe'),
    (Join-Path $env:LOCALAPPDATA 'fnm_multishells\node.exe')
  )
  foreach ($p in $candidates) {
    if ($p -and (Test-Path -LiteralPath $p)) { return $p }
  }
  # machine PATH may be incomplete under elevated shell
  $machinePath = [Environment]::GetEnvironmentVariable('Path', 'Machine')
  $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  $env:Path = @($machinePath, $userPath, $env:Path) -join ';'
  $cmd2 = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd2 -and $cmd2.Source) { return $cmd2.Source }
  return $null
}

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

$nodeExe = Find-NodeExe
if (-not $nodeExe) {
  throw 'Node.js not found. Install LTS from https://nodejs.org (Add to PATH), open NEW admin cmd, run node -v, then rerun install.'
}
Write-Host "Using node: $nodeExe"

$poc = Join-Path $root 'poc\Zk9500Poc.exe'
if (-not (Test-Path $poc)) {
  throw "Missing $poc"
}

# Mark of the Web + SmartScreen: unblock everything under this package
function Unblock-Tree([string]$dir) {
  if (-not (Test-Path -LiteralPath $dir)) { return }
  Get-ChildItem -LiteralPath $dir -Recurse -File -ErrorAction SilentlyContinue | ForEach-Object {
    try { Unblock-File -LiteralPath $_.FullName -ErrorAction SilentlyContinue } catch {}
    try {
      $zone = $_.FullName + ':Zone.Identifier'
      if (Test-Path -LiteralPath $zone) { Remove-Item -LiteralPath $zone -Force -ErrorAction SilentlyContinue }
    } catch {}
  }
}
Write-Host 'Unblocking package files (Zone.Identifier)...'
Unblock-Tree $root

# Detect Smart App Control (common cause of spawn UNKNOWN on Win11)
try {
  $sac = Get-ItemProperty -Path 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy' -Name 'VerifiedAndReputablePolicyState' -ErrorAction SilentlyContinue
  # 0=Off 1=Enforce 2=Evaluation
  if ($sac -and [int]$sac.VerifiedAndReputablePolicyState -eq 1) {
    Write-Host ''
    Write-Host 'WARNING: Smart App Control is ON (Enforce).' -ForegroundColor Yellow
    Write-Host 'It blocks unsigned Zk9500Poc.exe -> website shows ZK-E10 / spawn UNKNOWN.'
    Write-Host 'Fix: Windows Security > App and browser control > Smart App Control > Off'
    Write-Host 'Then reboot and run test-poc.cmd again.'
    Write-Host ''
  }
} catch {}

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
Write-Host 'Also need: .NET 8 Desktop Runtime x86 + ZKFinger SDK 5.3'
Write-Host 'Open https://dragongym.kepsap.com/customer-checkin'
Write-Host 'Press Enter to close...'
[void][Console]::ReadLine()
