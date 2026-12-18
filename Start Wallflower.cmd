@echo off
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Wallflower requires Node.js 24.7 or newer.
  pause
  exit /b 1
)
node -e "process.exit(typeof require('node:crypto').argon2 === 'function' ? 0 : 1)"
if errorlevel 1 (
  echo Install Node.js 24.7 or newer to use encrypted workspaces.
  pause
  exit /b 1
)
if not exist node_modules\electron\dist\electron.exe (
  echo Run npm ci and npm run setup-desktop once before using Wallflower offline.
  pause
  exit /b 1
)
node app.mjs
if errorlevel 1 pause
