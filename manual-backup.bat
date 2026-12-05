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

echo.
echo  Backup complete! Check the backups\ folder.
echo.
pause
