@echo off
REM ╔══════════════════════════════════════════════════════════════╗
REM ║     Ob/Gyn Clinic System - START SERVER                      ║
REM ║     Run on the SERVER machine only.                          ║
REM ╚══════════════════════════════════════════════════════════════╝

title Ob/Gyn Clinic - API Server (Port 3001)

echo.
echo  Starting Ob/Gyn Clinic API Server...
echo  Press Ctrl+C to stop.
echo.

cd /d "%~dp0server"

REM Check if .env exists
IF NOT EXIST ".env" (
    echo [WARNING] .env file not found! Copying from .env.example...
    copy ".env.example" ".env"
    echo [WARNING] Please edit .env and set JWT_SECRET before going live!
    echo.
)

REM Check if node_modules exists
IF NOT EXIST "node_modules" (
    echo [INFO] Installing server dependencies...
    call npm install
)

REM Start the server
node src/index.js

pause
