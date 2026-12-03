import { defineConfig } from '@playwright/test'

// Situation tests only (npm run e2e:situations). One worker: they share e2e.db.
export default defineConfig({
    testDir: 'e2e/situations',
    testMatch: '*.spec.ts',
    workers: 1,
    fullyParallel: false,
    timeout: 120_000,
    expect: { timeout: 20_000 }, // next dev compiles each screen and route the first time it is opened
    globalSetup: './e2e/situations/global-setup.ts',
    reporter: [['list'], ['json', { outputFile: 'e2e/situations/findings.json' }]],
    use: {
        baseURL: 'http://localhost:3100',
        viewport: { width: 1366, height: 768 },
        hasTouch: true,
        // Headless by default; add `-- --headed` (or use e2e:situations:ui) to watch.
        locale: 'en-US',
        timezoneId: 'Asia/Vientiane',
        screenshot: 'only-on-failure',
        // SLOWMO=600 pauses that many ms between steps, to follow a headed run by eye.
        launchOptions: { slowMo: Number(process.env.SLOWMO) || 0 },
    },
    webServer: {
        command: 'npx cross-env DATABASE_URL=file:./e2e.db SITUATIONS_CLOCK=1 SESSION_SECRET=situations-only-secret-0123456789abcdef next dev -p 3100',
        // A static file, not a page: every page's layout reads Settings (the
        // shop currency), which would open e2e.db before globalSetup deletes it.
        url: 'http://localhost:3100/icon.svg',
        reuseExistingServer: false,
        timeout: 300_000, // first compile on this laptop's D: drive is slow
        stdout: 'pipe',
    },
})
