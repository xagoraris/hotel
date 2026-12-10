@echo off
REM Mazevei ta DUID olon ton tileoraseon tou tvs.txt (prepei na einai anoixtes kai se Developer Mode).
set SDB=C:\tizen-studio\tools\sdb.exe
cd /d "%~dp0"
if exist duids.txt del duids.txt
if exist duids-map.txt del duids-map.txt
for /f "eol=# tokens=1,2" %%a in (tvs.txt) do (
  "%SDB%" connect %%a >nul 2>&1
  set FOUND=
  for /f "delims=" %%d in ('"%SDB%" -s %%a:26101 shell 0 getduid 2^>nul') do (
    echo %%d>>duids.txt
    echo %%a %%b %%d>>duids-map.txt
    echo OK    %%a %%b %%d
  )
  findstr /c:"%%a " duids-map.txt >nul 2>&1 || echo FAIL  %%a %%b  ^(anoixti? Developer Mode? IP laptop?^)
)
echo.
echo Ta DUID einai sto duids.txt  (gia ton Certificate Manager: "Import a DUID list file")
pause
