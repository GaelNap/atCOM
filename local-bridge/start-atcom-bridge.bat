@echo off
rem Starts the atCOM serial bridge for the atCOM web app.
rem Installs its only dependency (serialport) the first time it runs.
rem Optional arguments are passed on, e.g.  start-atcom-bridge.bat --fake
cd /d "%~dp0"
if not exist "node_modules\serialport" (
  echo Installing serialport for the atCOM bridge - first start only...
  call npm install --omit=dev
  if errorlevel 1 (
    echo.
    echo npm install failed. Is Node.js 18 or newer installed? https://nodejs.org
    pause
    exit /b 1
  )
)
node "%~dp0atcom-bridge.mjs" %*
pause
