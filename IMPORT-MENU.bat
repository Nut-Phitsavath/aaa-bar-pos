@echo off
rem New baht till (after npm run setup, Thai baht): loads the menu from the
rem menu-export folder next to this file, or from a folder dropped onto it.
rem Asks the rate (kip per 1 baht) and to confirm. Refuses on a till that is not empty.
cd /d "%~dp0"
set "FOLDER=%~1"
if "%FOLDER%"=="" set "FOLDER=%~dp0menu-export"
node prisma\menuImport.js "%FOLDER%"
pause
