@echo off
setlocal
echo IWCSD MO2 Companion installer
echo.
set /p MO2DIR=Enter your MO2 installation folder (example C:\Modding\MO2):
if not exist "%MO2DIR%\plugins" (
  echo Could not find "%MO2DIR%\plugins"
  pause
  exit /b 1
)
xcopy /E /I /Y "%~dp0mo2\iwcsd" "%MO2DIR%\plugins\iwcsd"
echo.
echo Installed. Restart MO2 and open Tools -^> IWCSD - Download Monitor.
pause
