import { Prisma, PrismaClient } from "@prisma/client"
import { now, testClockEnabled } from "./clock"

const globalForPrisma = global as unknown as {
  prisma: PrismaClient
  prismaPragmasApplied?: boolean
}

export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient()

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma

// Situation tests' clock: @default(now()) is filled in by Prisma with the real
// time, so while the test clock is on, give those fields lib/clock's now() instead.
// Never registered in a production build (testClockEnabled is false there).
// shortcut: top-level create/createMany/upsert only, nested creates keep real time; extend if a situation needs them.
const nowFields = new Map(Prisma.dmmf.datamodel.models.map(m => [
  m.name,
  m.fields.filter(f => (f.default as { name?: string } | undefined)?.name === "now").map(f => f.name),
]))
if (testClockEnabled() && !(globalForPrisma as { clockHooked?: boolean }).clockHooked) {
  (globalForPrisma as { clockHooked?: boolean }).clockHooked = true
  const stamp = (data: Record<string, unknown> | undefined, fields: string[]) => {
    if (data) for (const f of fields) if (data[f] === undefined) data[f] = now()
  }
  prisma.$use((params, next) => {
    const fields = (params.model && nowFields.get(params.model)) || []
    if (fields.length) {
      if (params.action === "create") stamp(params.args?.data, fields)
      if (params.action === "createMany") [params.args?.data].flat().forEach(d => stamp(d, fields))
      if (params.action === "upsert") stamp(params.args?.create, fields)
    }
    return next(params)
  })
}

// SQLite tuning. WAL lets readers (e.g. the remote monitor / mom's phone) see a
// consistent committed snapshot while the cashier writes concurrently, instead
// of one blocking the other. busy_timeout makes a writer wait up to 5s for a
// lock rather than immediately throwing "database is locked". journal_mode=WAL
// is persisted in the DB file, so this effectively only needs to run once; the
// guard also prevents it re-running on dev hot-reloads.
if (!globalForPrisma.prismaPragmasApplied) {
  globalForPrisma.prismaPragmasApplied = true
    ; (async () => {
      try {
        await prisma.$queryRawUnsafe("PRAGMA journal_mode=WAL;")
        await prisma.$queryRawUnsafe("PRAGMA busy_timeout=5000;")
      } catch (e) {
        console.error("Failed to apply SQLite PRAGMAs (WAL/busy_timeout):", e)
      }
    })()
}
