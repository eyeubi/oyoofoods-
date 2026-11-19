@echo off
rem Starts the Oyoo Foods demo: customer, restaurant and rider apps (web builds) and the admin dashboard,
rem then opens them in Chrome. The apps use the hosted Supabase dev project, so the PC needs internet.
setlocal
title Oyoo Foods demo
set "ROOT=%~dp0..\.."
pushd "%ROOT%"
set "ROOT=%CD%"
popd

rem Expo should not open its own browser tab; this script opens the windows below.
set BROWSER=none

echo Starting the Oyoo Foods demo servers. The first start takes a minute or two...
rem --clear rebuilds Metro's cache each time, so a reinstall of node_modules never leaves it stale.
rem /D sets each window's folder; Expo needs the folder with an upper-case drive letter (C:\...).
start "Oyoo Customer app (8081)" /min /D "%ROOT%\apps\customer" cmd /c npx expo start --web --clear --port 8081
start "Oyoo Restaurant app (8082)" /min /D "%ROOT%\apps\merchant" cmd /c npx expo start --web --clear --port 8082
start "Oyoo Rider app (8083)" /min /D "%ROOT%\apps\rider" cmd /c npx expo start --web --clear --port 8083
rem Next.js can stop once to show an upgrade notice; the second "pnpm dev" then starts the dashboard.
start "Oyoo Admin dashboard (3000)" /min /D "%ROOT%\apps\admin" cmd /c "pnpm dev || pnpm dev"

echo Waiting for the servers to answer...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "foreach ($p in 8081, 8082, 8083, 3000) { for ($i = 0; $i -lt 150; $i++) { try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 ('http://localhost:' + $p + '/') | Out-Null; Write-Host ('  ready: ' + $p); break } catch { Start-Sleep -Seconds 2 } } }"

rem Phone-sized windows for the three apps, in their own Chrome profile so sizes stick and your
rem normal Chrome is left alone. Falls back to the default browser without Chrome.
set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
set "PROFILE=%LOCALAPPDATA%\OyooDemoChrome"
if exist "%CHROME%" (
  start "" "%CHROME%" --user-data-dir="%PROFILE%" --app=http://localhost:8081 --window-size=430,900 --window-position=0,0
  start "" "%CHROME%" --user-data-dir="%PROFILE%" --app=http://localhost:8082 --window-size=430,900 --window-position=440,0
  start "" "%CHROME%" --user-data-dir="%PROFILE%" --app=http://localhost:8083 --window-size=430,900 --window-position=880,0
  start "" "%CHROME%" --user-data-dir="%PROFILE%" --new-window http://localhost:3000
) else (
  start "" http://localhost:8081
  start "" http://localhost:8082
  start "" http://localhost:8083
  start "" http://localhost:3000
)

echo.
echo Demo is running:
echo   Customer app     http://localhost:8081
echo   Restaurant app   http://localhost:8082
echo   Rider app        http://localhost:8083
echo   Admin dashboard  http://localhost:3000
echo The first screen of each app can take up to a minute to load the first time.
echo Use "Oyoo Demo - Stop" to close everything.
timeout /t 15 >nul
