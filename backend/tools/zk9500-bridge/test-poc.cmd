@echo off
cd /d "%~dp0"
echo Unblocking poc files first...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "Get-ChildItem -LiteralPath '%CD%\poc' -Recurse -File -ErrorAction SilentlyContinue | ForEach-Object { try { Unblock-File -LiteralPath $_.FullName } catch {} }"
cd /d "%~dp0poc"
echo === Zk9500Poc self-test ===
echo Folder: %CD%
dir /b Zk9500Poc.exe AxInterop.ZKFPEngXControl.dll Interop.ZKFPEngXControl.dll 2>nul
echo.
echo Starting. If Smart App Control popup appears: turn SAC Off (see CUSTOMER-SETUP.txt)
set ZK9500_ENROLL_COUNT=1
Zk9500Poc.exe
echo ExitCode=%ERRORLEVEL%
echo.
echo If blocked by Smart App Control: Windows Security ^> App and browser control ^> Smart App Control ^> Off, then reboot.
echo If engine fails: run ZKFinger SDK setup.exe as Admin, plug USB, retry.
pause
