@echo off
chcp 65001 >nul
title Aqua Motion Platform (API + Dual Websites)
echo ============================================
echo   Aqua Motion Swim Academy - Dual Platform
echo ============================================
echo.
echo   Website 1 (Public + Swimmer Portal): http://localhost:4100
echo   Website 2 (Management Workspaces):   http://localhost:4200
echo   Backend API & SQLite Database:       http://localhost:4000
echo.
node "%~dp0server\server.js"
pause
