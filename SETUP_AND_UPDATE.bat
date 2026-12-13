@echo off
title CyclePro ERP — Setup and Update
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1"
if %ERRORLEVEL% NEQ 0 (
  echo.
  echo Setup finished with errors (exit code %ERRORLEVEL%).
  pause
  exit /b %ERRORLEVEL%
)
echo.
pause
