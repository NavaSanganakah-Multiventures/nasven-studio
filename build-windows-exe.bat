@echo off
title Build Windows Desktop EXE
echo ============================================
echo   Building Windows Installer & Portable EXE
echo ============================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js 22 LTS is required: https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Installing dependencies...
  call npm install
)

echo Running electron-builder for Windows x64...
set CSC_IDENTITY_AUTO_DISCOVERY=false
call npm run dist:win

if %errorlevel% equ 0 (
  echo.
  echo [SUCCESS] Check the "release" folder for your .exe installer and portable app!
  explorer release
) else (
  echo [ERROR] Build failed. Check logs above.
)
pause
