@echo off
setlocal EnableExtensions
title Mangesh Alloys ERP - stopping
cd /d "%~dp0"

echo Stopping the API (port 4000) and the web app (port 5173)...
for %%P in (4000 5173) do (
  for /f "tokens=5" %%I in ('netstat -ano ^| findstr /r /c:":%%P .*LISTENING"') do (
    taskkill /pid %%I /t /f >nul 2>&1 && echo   stopped process %%I on port %%P
  )
)

echo Stopping the database container (data is kept)...
docker compose --env-file server\.env stop db >nul 2>&1 && echo   database stopped.

echo.
echo Done. Run start.bat to start everything again.
timeout /t 5 >nul
