@echo off
:: Run as Administrator recommended
cd /d "%~dp0"
echo Unblocking all files under:
echo   %CD%
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "Get-ChildItem -LiteralPath '%CD%' -Recurse -File | ForEach-Object { try { Unblock-File -LiteralPath $_.FullName } catch {}; try { $z=$_.FullName+':Zone.Identifier'; if (Test-Path -LiteralPath $z) { Remove-Item -LiteralPath $z -Force } } catch {} }; Write-Host 'Done unblock.'"
echo.
echo If Windows still shows Smart App Control dialog for Zk9500Poc.exe:
echo   1. Open Windows Security
echo   2. App and browser control
echo   3. Smart App Control - turn Off
echo   4. Reboot
echo   5. Run test-poc.cmd
echo.
pause
