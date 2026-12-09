@echo off
setlocal EnableExtensions
title 3iLens - stop (Docker)
rem ===========================================================================
rem  Stops the 3iLens backend and frontend containers (docker compose stop).
rem  The containers and the database volume are kept, so the next start.bat is
rem  fast. To stop servers started by start-local.bat, use stop-local.bat.
rem ===========================================================================
cd /d "%~dp0"
echo.
echo  Stopping the 3iLens containers...
docker info --format "{{.ServerVersion}}" >nul 2>&1
if errorlevel 1 (
  echo  Docker is not running, so there is nothing to stop.
  set "RC=0"
  goto :done
)
docker compose stop
set "RC=%errorlevel%"
if "%RC%"=="0" (echo  Done.) else (echo  The containers could not be stopped - see the message above.)
:done
echo.
if not "%THREEILENS_NO_PAUSE%"=="1" pause
exit /b %RC%
