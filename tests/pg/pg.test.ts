import { PGlite } from '@electric-sql/pglite'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { Db } from '../../src/domain/db.ts'
import * as ops from '../../src/domain/ops.ts'
import { rulesReader } from '../../src/domain/rules-reader.ts'
import { DEMO_DAY, seed } from '../../src/domain/seed.ts'
import { migratePg, pgDb } from '../../src/server/pg-db.ts'
import { sqlFiles } from '../../src/server/sql-files.ts'
import { ask, JANA, OLE } from '../helpers.ts'

/**
 * The pg driver and the migration script. With TEST_DATABASE_URL (GitHub Actions has a real Postgres
 * server) the connections are truly parallel. Without it PGlite answers, one query at a time.
 */
const real = process.env.TEST_DATABASE_URL
const PORT = 4119
let server: PGLiteSocketServer | undefined
let db: Db
let end: () => Promise<void>

beforeAll(async () => {
  if (!real) {
    server = new PGLiteSocketServer({ db: await PGlite.create({ extensions: { btree_gist } }), port: PORT, host: '127.0.0.1', maxConnections: 16 })
    await server.start()
  }
  const url = real ?? `postgres://postgres@127.0.0.1:${PORT}/postgres`
  expect(await migratePg(url, await sqlFiles())).toEqual(['0001_schema.sql', '0002_rules.sql'])
  expect(await migratePg(url, await sqlFiles())).toEqual([])
  ;({ db, end } = pgDb(url))
  await db.transaction(seed)
})
afterAll(async () => {
  await end()
  await server?.stop()
})

it('reads the same values through the pg driver as in the browser', async () => {
  const { flats, bookings } = await ops.getBoard(db, JANA)
  expect(flats).toHaveLength(30)
  expect(bookings.find((b) => b.flatId === 'F01')).toEqual({ id: expect.any(String) as unknown, flatId: 'F01', label: 'Insulation crew, 5 people', source: 'desk', people: 5, arrival: '2027-02-08', departure: '2027-02-27' })
})

it('lets one of eight people win the same flats, and leaves no half booking', async () => {
  const request = ask(8, '2027-06-01', '2027-06-22')
  const offers = await Promise.all(
    Array.from({ length: 8 }, async (_, i) => {
      const enquiry = await ops.addEnquiry(db, JANA, rulesReader, { text: `8 Leute nach Leuna, Anfrage ${i}`, receivedOn: DEMO_DAY })
      // Half of them ask for the flats in the other order.
      return ops.draftOffer(db, JANA, { enquiryId: enquiry.id, request, flatIds: i % 2 ? ['F01', 'F04'] : ['F04', 'F01'], lang: 'de', today: DEMO_DAY })
    }),
  )
  const results = await Promise.all(offers.map((o, i) => ops.approveOffer(db, i % 2 ? JANA : OLE, o.id)))
  expect(results.filter((r) => r.ok)).toHaveLength(1)
  for (const r of results) if (!r.ok) expect(r.blockedBy.map((b) => b.flatId)).toEqual(['F01', 'F04'])
  const rows = await db.transaction((tx) => tx.query<{ n: number; nights: number }>(`select (select count(*)::int from bookings where lower(stay) = '2027-06-01') as n, (select count(*)::int from bed_nights where night >= '2027-06-01') as nights`))
  expect(rows).toEqual([{ n: 2, nights: 8 * 21 }])
})

it('lets one of two imports and phone bookings win the same nights', async () => {
  const source = 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:race@portal.example\nDTSTART;VALUE=DATE:20270701\nDTEND;VALUE=DATE:20270708\nEND:VEVENT\nEND:VCALENDAR'
  const [imported, phone] = await Promise.allSettled([
    ops.importCalendar(db, JANA, { flatId: 'F03', source, today: DEMO_DAY }),
    ops.bookDirect(db, OLE, { flatId: 'F03', label: 'Phone booking', people: 1, arrival: '2027-07-03', departure: '2027-07-09' }),
  ])
  expect(imported.status).toBe('fulfilled')
  if (imported.status === 'fulfilled') expect(imported.value.clashes.length === 1).toBe(phone.status === 'fulfilled')
})
