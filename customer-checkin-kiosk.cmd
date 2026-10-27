@echo off
setlocal
set "URL=http://127.0.0.1:5173/customer-checkin"
set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" (
  echo ไม่พบ Google Chrome
  pause
  exit /b 1
)
start "Fitness Customer Check-in" "%CHROME%" --user-data-dir="%LocalAppData%\FitnessCustomerCheckinChrome" --app="%URL%" --start-fullscreen --no-first-run --no-default-browser-check --autoplay-policy=no-user-gesture-required
endlocal
