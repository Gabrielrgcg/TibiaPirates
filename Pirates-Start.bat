@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto neednode
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>24||a===24&&b>=7?0:1)"
if errorlevel 1 goto neednode
node scripts/launch.mjs
if errorlevel 1 pause
exit /b
:neednode
echo Install Node.js 24.7 or newer from https://nodejs.org/ and run this file again.
pause
exit /b 1
