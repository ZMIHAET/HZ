@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js LTS, then open START.bat again.
  start "" "https://nodejs.org/"
  pause
  exit /b
)
if not exist "node_modules\socket.io\package.json" (
  call npm.cmd ci
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
set PORT=3210
echo HOST: http://127.0.0.1:3210/host
echo Keep this window open.
node server.js --open
pause
