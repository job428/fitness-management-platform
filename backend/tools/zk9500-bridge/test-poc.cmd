@echo off
cd /d "%~dp0poc"
echo === Zk9500Poc self-test ===
echo Folder: %CD%
dir /b Zk9500Poc.exe AxInterop.ZKFPEngXControl.dll Interop.ZKFPEngXControl.dll 2>nul
echo.
echo Starting (3s). Place finger if device connected...
set ZK9500_ENROLL_COUNT=1
Zk9500Poc.exe
echo ExitCode=%ERRORLEVEL%
echo.
echo If Windows says missing framework: this package is self-contained — re-copy full poc folder.
echo If engine fails: run ZKFinger SDK setup.exe as Admin, plug USB, retry.
pause
