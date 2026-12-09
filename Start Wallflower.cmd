@echo off
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Wallflower requires Node.js 24 or newer.
  pause
  exit /b 1
)
node app.mjs
if errorlevel 1 pause
