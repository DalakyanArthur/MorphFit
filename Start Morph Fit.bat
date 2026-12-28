@echo off
cd /d "%~dp0"
if not exist "node_modules\node-win-x64\bin\node.exe" (
  call npm.cmd ci --no-fund --no-audit --ignore-scripts
  if errorlevel 1 goto failed
)
if not exist "dist\server.mjs" (
  call npm.cmd run build
  if errorlevel 1 goto failed
)
start "" /b powershell.exe -NoProfile -Command "for ($i=0;$i -lt 20;$i++) {try { $s=Invoke-RestMethod 'http://127.0.0.1:4318/api/status' -TimeoutSec 1; if ($null -ne $s.configured) {Start-Process 'http://127.0.0.1:4318'; break} } catch {}; Start-Sleep -Milliseconds 500 }"
node scripts\launch.cjs
if not errorlevel 1 exit /b
:failed
pause
