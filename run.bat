@echo off
chcp 65001 >nul
cd /d "%~dp0"
if "%HOST%"=="" set HOST=127.0.0.1
if "%PORT%"=="" set PORT=8080
echo.
echo   Nazzel - http://%HOST%:%PORT%
echo   Admin  - http://%HOST%:%PORT%/admin
echo.
node server.js
pause
