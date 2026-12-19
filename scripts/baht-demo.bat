@echo off
:: Baht demo till: its own database (prisma\baht-demo.db) with mock data, on port 3001.
:: Two warehouses on: Big (mainStock) holds half of max, Small (subStock) the seeded stock.
:: Never touches dev.db or the shop data. Delete prisma\baht-demo.db to rebuild from scratch.
cd /d "%~dp0.."
set "DATABASE_URL=file:./baht-demo.db"
set "POS_TILL="

if exist prisma\baht-demo.db goto run
echo Building the baht demo database...
call node node_modules\prisma\build\index.js migrate deploy || goto fail
call node prisma\seedBarData.js || goto fail
call node prisma\seedDemoHistory.js || goto fail
call node -e "const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();const set=(key,value)=>p.setting.upsert({where:{key},update:{value},create:{key,value}});(async()=>{await set('currency','THB');await set('stock_mode','two');await p.$executeRawUnsafe('UPDATE Ingredient SET mainStock = maxStock / 2')})().finally(()=>p.$disconnect())" || goto fail

:run
echo.
echo Baht demo till: http://127.0.0.1:3001   (admin/1675  manager/2468  staff1/3978)
echo Close this window to stop it.
echo.
node node_modules\next\dist\bin\next dev --hostname 127.0.0.1 --port 3001
goto :eof

:fail
echo.
echo Setup failed - see the message above. Delete prisma\baht-demo.db before trying again.
if exist prisma\baht-demo.db del prisma\baht-demo.db
pause
exit /b 1
