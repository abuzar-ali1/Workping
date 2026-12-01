@echo off
title WorkPing server - keep this window open
cd /d "%~dp0web"
echo.
echo  ==========================================
echo    WorkPing is starting...
echo    Keep this window OPEN while using WorkPing.
echo    Close this window to stop WorkPing.
echo  ==========================================
echo.
start "" cmd /c "timeout /t 10 /nobreak >nul & start http://localhost:3000"
call npm run dev
echo.
echo WorkPing stopped. Press any key to close.
pause >nul
