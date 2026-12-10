@echo off
title 3iLens - stop
cd /d "%~dp0"
docker compose stop
pause
