@echo off
rem Stops the Oyoo Foods demo servers started by start-demo.bat (whatever listens on 8081-8083 and 3000).
title Stop Oyoo Foods demo
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "foreach ($p in 8081, 8082, 8083, 3000) { $c = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; if ($c) { Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue; Write-Host ('stopped port ' + $p) } else { Write-Host ('port ' + $p + ' was not running') } }"
echo Done.
timeout /t 5 >nul
