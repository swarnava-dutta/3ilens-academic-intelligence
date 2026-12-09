@echo off
setlocal EnableExtensions
title 3iLens (Docker)
rem ===========================================================================
rem  3iLens - one-click start in Docker (two containers: backend and frontend)
rem
rem  Double-click this file. It will:
rem    1. install Docker Desktop if it is missing (winget), or start it if it
rem       is installed but not running
rem    2. create .env from .env.example if it is missing, and add the two
rem       container secrets once (random values, never shown)
rem    3. stop any local (non-Docker) 3iLens servers from start-local.bat
rem    4. build the images only when the code changed since the last build
rem       (first run: a few minutes; later starts: seconds)
rem    5. start the backend and frontend containers in parallel, wait until
rem       both answer, and open http://localhost:3000
rem
rem  Stop: stop.bat.   Run without Docker: start-local.bat / stop-local.bat.
rem  Switches (set before running): THREEILENS_NO_BROWSER=1, THREEILENS_NO_PAUSE=1,
rem  THREEILENS_REBUILD=1 (force a rebuild of both images).
rem ===========================================================================
cd /d "%~dp0"
set "ROOT=%~dp0"
set "ROOT=%ROOT:~0,-1%"
set "PS_EXE=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if not exist "%PS_EXE%" set "PS_EXE=powershell.exe"
set "ARGS=-Root "%ROOT%""
if "%THREEILENS_NO_BROWSER%"=="1" set "ARGS=%ARGS% -NoBrowser"
if "%THREEILENS_REBUILD%"=="1" set "ARGS=%ARGS% -Rebuild"

echo.
echo  =============================================================
echo    3iLens Academic Intelligence - starting in Docker
echo  =============================================================
echo.
"%PS_EXE%" -NoProfile -ExecutionPolicy Bypass -File "%ROOT%\scripts\docker-up.ps1" %ARGS%
set "RC=%errorlevel%"
echo.
if not "%RC%"=="0" if not "%THREEILENS_NO_PAUSE%"=="1" pause
exit /b %RC%
