@echo off
REM Splendour - ypografi kai egkatastasi stin tileorasi (Developer Mode)
set TV=192.168.45.14
set PROFILE=splendour2
if not "%1"=="" set TV=%1
set TIZEN=C:\tizen-studio\tools\ide\bin\tizen.bat
set SDB=C:\tizen-studio\tools\sdb.exe
set SRC=%~dp0
set WORK=%LOCALAPPDATA%\splendour-tv

echo === 0. Antigrafi se fakelo xoris kena: %WORK% ===
if exist "%WORK%" rmdir /s /q "%WORK%"
mkdir "%WORK%"
copy /y "%SRC%config.xml" "%WORK%\" >nul
copy /y "%SRC%index.html" "%WORK%\" >nul
copy /y "%SRC%icon.png" "%WORK%\" >nul
cd /d %WORK%

echo === 1. Syndesi me tileorasi %TV% ===
"%SDB%" connect %TV%
"%SDB%" devices

echo === 2. Ypografi me to profil %PROFILE% ===
call "%TIZEN%" package -t wgt -s %PROFILE% -- %WORK%
if not exist %WORK%\Splendour.wgt (echo APOTYXIA: den dimiourgithike to Splendour.wgt & dir %WORK% & exit /b 1)
copy /y %WORK%\Splendour.wgt "%SRC%" >nul

echo === 3. Egkatastasi ===
call "%TIZEN%" install -n Splendour.wgt -s %TV%:26101 -- %WORK%

echo === 4. Ekkinisi ===
call "%TIZEN%" run -p SplndrRoom.HotelRoom -s %TV%:26101
echo.
echo TELOS. Steile stigmiotypo aytou tou parathyrou.
if "%NOPAUSE%"=="" pause
