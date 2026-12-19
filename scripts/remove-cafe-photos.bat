@echo off
rem One time, after UPDATE-SHOP.bat: deletes the old cafe photos this till's
rem menu does not use. Lists them and asks first.
cd /d "%~dp0.."
node prisma\removeCafePhotos.js
pause
