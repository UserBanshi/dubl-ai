@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "HOST=127.0.0.1"
set "PORT=8787"

if exist ".env" (
  for /f "tokens=1,2 delims==" %%A in ('python -c "from dotenv import dotenv_values; c=dotenv_values(chr(46)+chr(101)+chr(110)+chr(118)); print(chr(72)+chr(79)+chr(83)+chr(84)+chr(61)+(c.get(chr(72)+chr(79)+chr(83)+chr(84)) or chr(49)+chr(50)+chr(55)+chr(46)+chr(48)+chr(46)+chr(48)+chr(46)+chr(49)).strip()); print(chr(80)+chr(79)+chr(82)+chr(84)+chr(61)+(c.get(chr(80)+chr(79)+chr(82)+chr(84)) or chr(56)+chr(55)+chr(56)+chr(55)).strip())"') do set "%%A=%%B"
)

echo Starting Dubl studio at http://%HOST%:%PORT% ...
start "" "http://%HOST%:%PORT%"
python -m uvicorn backend.main:app --host %HOST% --port %PORT%
pause
