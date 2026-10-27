@echo off
rem Start frontend dev server (Vite, port 5173)
cd /d "C:\Users\Asus\Documents\Programming\Doing\Dev\fitness-management-platform\frontend"
if not exist "%~dp0logs" mkdir "%~dp0logs"
npm run dev >> "%~dp0logs\frontend.log" 2>&1
