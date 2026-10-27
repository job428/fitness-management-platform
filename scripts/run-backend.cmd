@echo off
rem Start backend dev server (NestJS, port 4000)
cd /d "C:\Users\Asus\Documents\Programming\Doing\Dev\fitness-management-platform\backend"
if not exist "%~dp0logs" mkdir "%~dp0logs"
npm run dev >> "%~dp0logs\backend.log" 2>&1
