import { execSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { assertTestDb } from './test-db.ts'

// A fresh e2e.db each run: migrate deploy (never db push) + the bar seed.
// No seedDemoHistory: it takes minutes and its 21 nights would blur report totals.
export default function globalSetup() {
    assertTestDb(process.env.DATABASE_URL)
    for (const f of ['e2e.db', 'e2e.db-journal', 'e2e.db-wal', 'e2e.db-shm']) {
        rmSync(`prisma/${f}`, { force: true })
    }
    const run = (cmd: string) => execSync(cmd, { stdio: 'inherit', env: process.env })
    run('npx prisma migrate deploy')
    run('node prisma/seedBarData.js')
    // The till runs in English while the owner watches (the shop default is Lao).
    run(`node -e "const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.setting.upsert({where:{key:'language'},update:{value:'en'},create:{key:'language',value:'en'}}).then(()=>p.$disconnect())"`)
}
