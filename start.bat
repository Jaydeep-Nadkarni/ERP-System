@echo off
setlocal EnableExtensions
title Mangesh Alloys ERP - starting
cd /d "%~dp0"

echo.
echo  ============================================
echo   Mangesh Alloys ERP - starting everything
echo  ============================================
echo.

rem ---------- 0. prerequisites ----------
where node >nul 2>&1 || (echo [ERROR] Node.js is not installed or not on PATH. Install Node.js 20+ and try again. & goto :fail)
where docker >nul 2>&1 || (echo [ERROR] Docker is not installed or not on PATH. Install Docker Desktop and try again. & goto :fail)

if not exist "client\.env" copy /y "client\.env.example" "client\.env" >nul
if not exist "server\.env" (
  copy /y "server\.env.example" "server\.env" >nul
  echo [SETUP] A new server\.env file was created from server\.env.example.
  echo         Open server\.env, replace every CHANGE_ME value, then run start.bat again.
  start "" notepad "server\.env"
  goto :fail
)

rem ---------- 1. Docker Desktop ----------
docker info >nul 2>&1
if not errorlevel 1 (
  echo [1/5] Docker Desktop is running.
  goto :docker_ready
)
echo [1/5] Starting Docker Desktop...
set "DD="
if exist "%LOCALAPPDATA%\Programs\DockerDesktop\Docker Desktop.exe" set "DD=%LOCALAPPDATA%\Programs\DockerDesktop\Docker Desktop.exe"
if exist "%ProgramFiles%\Docker\Docker\Docker Desktop.exe" set "DD=%ProgramFiles%\Docker\Docker\Docker Desktop.exe"
if not defined DD (
  echo [ERROR] Docker Desktop was not found. Start it manually and run start.bat again.
  goto :fail
)
start "" "%DD%"
set /a WAITED=0
:wait_docker
timeout /t 3 /nobreak >nul
docker info >nul 2>&1
if not errorlevel 1 goto :docker_ready
set /a WAITED+=3
if %WAITED% GEQ 180 (
  echo [ERROR] Docker Desktop did not start within 3 minutes.
  goto :fail
)
echo        waiting for Docker... %WAITED%s
goto :wait_docker
:docker_ready

rem ---------- 2. PostgreSQL ----------
echo [2/5] Starting the database container...
docker compose --env-file server\.env up -d db
if errorlevel 1 (echo [ERROR] Could not start the database container. & goto :fail)
set /a WAITED=0
:wait_db
docker exec mangesh-erp-db pg_isready -q >nul 2>&1
if not errorlevel 1 goto :db_ready
set /a WAITED+=2
if %WAITED% GEQ 90 (echo [ERROR] The database did not become ready within 90 seconds. & goto :fail)
timeout /t 2 /nobreak >nul
goto :wait_db
:db_ready
echo        database is ready.

rem ---------- 3. dependencies (first run only) ----------
if not exist "server\node_modules" (
  echo [3/5] Installing server packages ^(first run, takes a few minutes^)...
  call npm --prefix server install --no-audit --no-fund || goto :fail
) else (
  echo [3/5] Server packages present.
)
if not exist "client\node_modules" (
  echo        Installing client packages...
  call npm --prefix client install --no-audit --no-fund || goto :fail
)

rem ---------- 4. database migrations (safe, never deletes data) ----------
echo [4/5] Applying database migrations...
pushd server
if not exist "node_modules\.prisma\client\index.js" call npx prisma generate
call npm run db:migrate --silent
if errorlevel 1 (popd & echo [ERROR] Database migration failed. & goto :fail)
call npm run db:reporting --silent >nul 2>&1
popd

rem ---------- 5. API and web app ----------
echo [5/5] Starting the API and the web app...
netstat -ano | findstr /r /c:":4000 .*LISTENING" >nul
if errorlevel 1 (
  start "Mangesh ERP - API (port 4000)" /d "%~dp0server" cmd /k npm run dev
) else (
  echo        API already running on port 4000 - not started again.
)
netstat -ano | findstr /r /c:":5173 .*LISTENING" >nul
if errorlevel 1 (
  start "Mangesh ERP - Web (port 5173)" /d "%~dp0client" cmd /k npm run dev
) else (
  echo        Web app already running on port 5173 - not started again.
)

rem wait for the API health check, then open the browser
set /a WAITED=0
:wait_api
powershell -NoProfile -Command "try { (Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://localhost:4000/api/health).StatusCode } catch { exit 1 }" >nul 2>&1
if not errorlevel 1 goto :api_ready
set /a WAITED+=2
if %WAITED% GEQ 60 (echo [WARN] The API is not answering yet - check the "API" window for errors. & goto :open)
timeout /t 2 /nobreak >nul
goto :wait_api
:api_ready
echo        API is healthy.

:open
timeout /t 2 /nobreak >nul
start "" "http://localhost:5173"
echo.
echo  Mangesh Alloys ERP is running:  http://localhost:5173
echo  The API and the web app run in their own windows. Close those windows
echo  (or run stop.bat) to stop them. The database keeps running in Docker.
echo.
timeout /t 8 >nul
exit /b 0

:fail
echo.
echo  Startup did not complete. Read the message above.
pause
exit /b 1
