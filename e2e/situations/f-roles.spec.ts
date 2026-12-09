// F. Roles the owner makes (9 Dec 2026): a tick on the roles screen opens a
// page for everyone with that role, and nobody short of the owner can hand
// themselves more.
import { test, expect, soft, signIn, expectStatus, STAFF } from './kit.ts'

const OWNER = { username: 'admin', pin: '1675' }

test('F1 staff open the dashboard and shift history out of the box, not reports', async ({ till }) => {
    for (const path of ['/dashboard', '/shifts']) {
        await till.goto(path)
        await soft(till, `F1 staff open ${path}`, async () => { await expect(till).toHaveURL(new RegExp(path)) })
    }
    await till.goto('/reports')
    await soft(till, 'F1 staff typing /reports land on the floor plan', async () => { await expect(till).toHaveURL(/\/tables/) })
})

test('F2 the owner ticks Reports on Staff, and staff can open it', async ({ till }) => {
    const owner = await signIn(OWNER.username, OWNER.pin)
    const { roles } = await expectStatus(await owner.get('/api/access-roles'), 200)
    const staffRole = roles.find((r: any) => r.isDefault)
    const put = (pages: string[]) => owner.put(`/api/access-roles/${staffRole.id}`, {
        data: { name: staffRole.name, pages, canApprove: false, canManageStaff: false },
    })
    try {
        await expectStatus(await put([...staffRole.pages, 'reports']), 200)
        // The proxy may hold the old ticks for up to 15 s.
        await expect(async () => {
            await till.goto('/reports')
            await expect(till).toHaveURL(/\/reports/, { timeout: 2_000 })
        }).toPass({ timeout: 30_000, intervals: [3_000] })
    } finally {
        await expectStatus(await put(staffRole.pages), 200)
        await owner.dispose()
    }
})

test('F3 a migrated manager keeps the people screen, settings and the roles list', async ({ api }) => {
    await expectStatus(await api.get('/api/users'), 200)
    await expectStatus(await api.get('/api/access-roles'), 200)
    // ...but changing a role is the owner's alone.
    const res = await api.post('/api/access-roles', { data: { name: 'F3 sneaky', pages: ['reports'] } })
    expect(res.status()).toBe(404)
})

test('F4 a staff manager cannot give anyone, themselves included, the Manager role', async ({ api }) => {
    const users = await expectStatus(await api.get('/api/users'), 200)
    const me = users.find((u: any) => u.username === 'manager')
    const kee = users.find((u: any) => u.username === STAFF.username)
    for (const u of [me, kee]) {
        const res = await api.put(`/api/users/${u.id}`, {
            data: { name: u.name, username: u.username, role: 'STAFF', accessRoleId: 'role-manager', isActive: true },
        })
        expect(res.status(), u.username).toBe(403)
    }
    // Staff themselves cannot reach the staff list at all.
    const staff = await signIn(STAFF.username, STAFF.pin)
    expect((await staff.get('/api/users')).status()).toBe(403)
    await staff.dispose()
})
