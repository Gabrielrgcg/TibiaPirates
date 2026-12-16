@echo off
setlocal
set "PIRATES_SETUP=1"
call "%~dp0Pirates-Start.bat"
exit /b %errorlevel%
