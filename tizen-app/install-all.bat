@echo off
REM Egkathista to Splendour se oles tis tileoraseis tou tvs.txt, ti mia meta tin alli.
cd /d "%~dp0"
set NOPAUSE=1
if exist install-all.log del install-all.log
for /f "eol=# tokens=1,2" %%a in (tvs.txt) do (
  echo === %%a %%b ===
  call "%~dp0install-tv.bat" %%a > "%TEMP%\splendour-one.log" 2>&1
  type "%TEMP%\splendour-one.log" >> install-all.log
  findstr /c:"successfully installed" "%TEMP%\splendour-one.log" >nul && (echo    OK) || (echo    APOTYXIA - des to install-all.log)
)
echo.
echo Telos. Synopsi parapano, leptomereies sto install-all.log
pause
