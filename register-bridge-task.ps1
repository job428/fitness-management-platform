$ErrorActionPreference = 'Stop'
$start = 'C:\Users\Asus\Downloads\sunmi-scanner-bridge-win-x64\start-bridge.ps1'
$taskName = 'Sunmi Scanner Bridge'
$action = New-ScheduledTaskAction -Execute 'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$start`""
$trigger = New-ScheduledTaskTrigger -AtLogOn
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
Start-Sleep -Seconds 3
Get-ScheduledTask -TaskName $taskName | Select-Object TaskName,State
if (-not (Get-Process -Name SunmiInterception -ErrorAction SilentlyContinue)) { throw 'Bridge process did not start' }
Write-Output 'bridge_task_verified'
