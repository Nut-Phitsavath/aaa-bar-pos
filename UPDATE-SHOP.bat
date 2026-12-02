@echo off
rem Updates the shop's POS from GitHub. See scripts\update-shop.ps1.
rem One block on purpose: cmd reads it all before running it, and the update
rem may replace this file while it runs.
(
    cd /d "%~dp0"
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\update-shop.ps1"
    pause
    exit /b
)
