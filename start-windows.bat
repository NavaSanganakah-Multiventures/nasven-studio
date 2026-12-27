@echo off
title My Agent Studio - Local Launcher
echo ============================================
echo   Starting Your Custom AI Agent Studio...
echo ============================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js is not installed. Please install Node.js 22 LTS from https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Installing dependencies for first run...
  call npm install
  if %errorlevel% neq 0 (
    echo [ERROR] npm install failed.
    pause
    exit /b 1
  )
)

if not exist "dist" (
  echo Building UI bundle...
  call npm run build
  if %errorlevel% neq 0 (
    echo [ERROR] Build failed.
    pause
    exit /b 1
  )
)

echo Launching Desktop App...
call npx electron .
if %errorlevel% neq 0 (
  echo.
  echo Electron failed to launch — falling back to local browser server at http://localhost:4100
  start "" http://localhost:4100
  call npm start
)
pause
