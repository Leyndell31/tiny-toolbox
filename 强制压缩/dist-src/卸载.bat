@echo off
net session >nul 2>&1
if errorlevel 1 (
    echo.
    echo   请在本文件上点右键，选择「以管理员身份运行」。
    echo.
    pause
    exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0uninstall.ps1"
echo.
pause
