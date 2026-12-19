@echo off
REM ╔══════════════════════════════════════════════════════════════╗
REM ║     Ob/Gyn Clinic System - MANUAL BACKUP                     ║
REM ╚══════════════════════════════════════════════════════════════╝

title Ob/Gyn Clinic - Manual Backup

echo.
echo  Running manual database backup...
echo.

cd /d "%~dp0server"
node src/utils/backup.js
if errorlevel 1 goto backupFailed

echo.
echo  Backup complete! Check the server\backups\ folder.
echo.
pause
exit /b 0

:backupFailed
echo.
echo  Backup failed. Check the error above and try again.
echo.
pause
exit /b 1
