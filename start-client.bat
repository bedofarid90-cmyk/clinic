@echo off
REM ╔══════════════════════════════════════════════════════════════╗
REM ║     Ob/Gyn Clinic System - START CLIENT (Web UI)             ║
REM ║     Run on any workstation (server or client machines).      ║
REM ╚══════════════════════════════════════════════════════════════╝

title Ob/Gyn Clinic - Web UI (Port 3000)

echo.
echo  Starting Ob/Gyn Clinic Web UI...
echo  Open your browser at: http://localhost:3000
echo  Press Ctrl+C to stop.
echo.

cd /d "%~dp0client"

REM Check if node_modules exists
IF NOT EXIST "node_modules" (
    echo [INFO] Installing client dependencies...
    call npm install
)

REM If built dist exists, serve it statically offline using built-in Node server
IF EXIST "dist\index.html" (
    echo [INFO] Serving production build offline...
    node serve-dist.mjs
) ELSE (
    REM Fall back to Vite dev server
    echo [INFO] No build found. Starting Vite dev server...
    call npm run dev
)

pause
