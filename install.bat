@echo off
REM ╔══════════════════════════════════════════════════════════════╗
REM ║     Ob/Gyn Clinic Management System - Full Installer         ║
REM ║     Run this on the SERVER machine first, then on clients.   ║
REM ╚══════════════════════════════════════════════════════════════╝

echo.
echo ======================================================
echo  Ob/Gyn Clinic Management System - INSTALLER
echo ======================================================
echo.

REM Check Node.js
node --version >nul 2>&1
IF %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Node.js is NOT installed!
    echo Please download and install Node.js 18+ from:
    echo   https://nodejs.org/en/download
    pause
    exit /b 1
)

echo [OK] Node.js found: 
node --version
echo.

REM Ask role
echo Which machine is this?
echo   1. SERVER (main doctor PC or dedicated machine)
echo   2. CLIENT (receptionist or assistant workstation)
echo.
set /p ROLE="Enter 1 or 2: "

IF "%ROLE%"=="1" GOTO INSTALL_SERVER
IF "%ROLE%"=="2" GOTO INSTALL_CLIENT

echo Invalid choice. Exiting.
pause
exit /b 1

REM ─────────────────────────────────────────────
:INSTALL_SERVER
REM ─────────────────────────────────────────────
echo.
echo [SERVER] Installing server dependencies...
cd /d "%~dp0server"

IF NOT EXIST ".env" (
    copy ".env.example" ".env"
    echo [OK] Created server\.env - Please edit it and set JWT_SECRET!
)

IF EXIST "package-lock.json" (
    call npm ci
) ELSE (
    call npm install
)
IF %ERRORLEVEL% NEQ 0 (
    echo [ERROR] npm install failed for server!
    pause
    exit /b 1
)

echo.
echo [SERVER] Installing client dependencies...
cd /d "%~dp0client"
IF EXIST "package-lock.json" (
    call npm ci
) ELSE (
    call npm install
)
IF %ERRORLEVEL% NEQ 0 (
    echo [ERROR] npm install failed for client!
    pause
    exit /b 1
)

echo.
echo ======================================================
echo  SERVER INSTALLATION COMPLETE!
echo ======================================================
echo.
echo NEXT STEPS:
echo  1. Edit server\.env: set a unique JWT_SECRET (32+ chars), NODE_ENV=production, and COOKIE_SECURE=false if using plain HTTP on LAN
echo  2. Run: start-server.bat  (to start the API server)
echo  3. Run: start-client.bat  (to start the web UI on this machine)
echo  4. Find your IP with: ipconfig
echo  5. On client machines, set VITE_API_URL=http://YOUR_IP:3001
echo.
echo Demo credentials are disabled by default.
echo Enable SEED_DEMO_ACCOUNTS=true only for disposable development databases.
echo Production requires a unique JWT_SECRET and a one-time super-admin bootstrap password.
echo.
pause
GOTO END

REM ─────────────────────────────────────────────
:INSTALL_CLIENT
REM ─────────────────────────────────────────────
echo.
set /p SERVER_IP="Enter the server IP address (e.g. 192.168.1.100): "
echo %SERVER_IP%| findstr /R "^[0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*$" >nul
IF %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Invalid IPv4 address: %SERVER_IP%
    pause
    exit /b 1
)

echo.
echo [CLIENT] Installing client dependencies...
cd /d "%~dp0client"

REM Create .env for client pointing to server (no trailing space before redirect)
> .env echo VITE_API_URL=http://%SERVER_IP%:3001

IF EXIST "package-lock.json" (
    call npm ci
) ELSE (
    call npm install
)
IF %ERRORLEVEL% NEQ 0 (
    echo [ERROR] npm install failed!
    pause
    exit /b 1
)

echo.
echo [CLIENT] Building production bundle...
call npm run build
IF %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Build failed!
    pause
    exit /b 1
)

echo.
echo ======================================================
echo  CLIENT INSTALLATION COMPLETE!
echo ======================================================
echo.
echo Run start-client.bat to launch the clinic UI.
echo.
pause

:END
