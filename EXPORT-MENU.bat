@echo off
rem Kip till: writes the menu to the menu-export folder next to this file,
rem for IMPORT-MENU.bat on a new baht till. Only reads; safe while the bar is open.
cd /d "%~dp0"
node prisma\menuExport.js "%~dp0menu-export"
pause
