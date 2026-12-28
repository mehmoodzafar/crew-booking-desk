import type { PGlite } from '@electric-sql/pglite'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Db } from '../../src/domain/db.ts'
import * as ops from '../../src/domain/ops.ts'
import { DEMO_DAY, SAMPLE_CALENDAR } from '../../src/domain/seed.ts'
import type { StayRequest } from '../../src/domain/types.ts'
import { ask, JANA, MILENA, OLE, openWorld, sites } from '../helpers.ts'

let db: Db
let pg: PGlite
beforeEach(async () => {
  ;({ db, pg } = await openWorld())
})

const LEUNA = ask(8, '2027-01-11', '2027-02-01', undefined, { vehicles: 2, splitInvoices: true, costCentres: sites(['Leuna', 'chemiepark-leuna', 5], ['Schkopau', 'schkopau', 3]) })
const draft = (enquiryId: number, request: StayRequest, flatIds: string[]) => ops.draftOffer(db, JANA, { enquiryId, request, flatIds, lang: 'de', today: DEMO_DAY })
const count = async (table: string) => (await pg.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0]?.n

describe('approval', () => {
  it('books all flats, beds, cleaning and the audit entry together', async () => {
    const offer = await draft(1, LEUNA, ['F01', 'F04'])
    expect(await count('bed_nights')).toBe(0) // a draft reserves nothing
    const before = await count('bookings')
    const result = await ops.approveOffer(db, OLE, offer.id)
    expect(result).toMatchObject({ ok: true, offer: { status: 'approved', approvedBy: 'Ole Brandt' } })
    expect(await count('bookings')).toBe((before ?? 0) + 2)
    expect(await count('bed_nights')).toBe(8 * 21)
    expect((await ops.listCleaning(db, MILENA)).filter((t) => t.dueOn === '2027-02-01').map((t) => t.flatId)).toEqual(['F01', 'F04'])
    expect((await ops.listAudit(db, OLE))[0]).toMatchObject({ actor: 'Ole Brandt', action: 'offer approved' })
    await expect(ops.approveOffer(db, JANA, offer.id)).rejects.toMatchObject({ code: 'conflict', message: 'Already approved by Ole Brandt.' })
  })
  it('books nothing when one of two flats is taken, names the booking and offers the next best', async () => {
    const offer = await draft(1, LEUNA, ['F01', 'F04'])
    await ops.bookDirect(db, OLE, { flatId: 'F04', label: 'Phone booking', people: 2, arrival: '2027-01-30', departure: '2027-02-05' })
    const before = await count('bookings')
    const result = await ops.approveOffer(db, JANA, offer.id)
    expect(result).toMatchObject({ ok: false, blockedBy: [{ flatId: 'F04', label: 'Phone booking', arrival: '2027-01-30' }] })
    if (result.ok) return
    expect(result.next.plan?.uses.map((u) => u.flatId)).toEqual(['F01', 'F07'])
    expect([await count('bookings'), await count('bed_nights')]).toEqual([before, 0]) // F01 was not kept
    const second = await draft(1, LEUNA, ['F01', 'F07'])
    expect(await ops.approveOffer(db, JANA, second.id)).toMatchObject({ ok: true })
    expect((await ops.listAudit(db, OLE)).map((e) => e.action).slice(0, 4)).toEqual(['offer approved', 'offer drafted', 'approval refused', 'phone booking added'])
  })
  it('lets one of two people win the same beds at the same time', async () => {
    const a = await draft(1, LEUNA, ['F01', 'F04'])
    const b = await draft(2, ask(5, '2027-01-20', '2027-01-30'), ['F01'])
    const results = await Promise.all([ops.approveOffer(db, JANA, a.id), ops.approveOffer(db, OLE, b.id)])
    expect(results.map((r) => r.ok).sort()).toEqual([false, true])
  })
  it('lets one of two people win when both approve the same offer', async () => {
    const offer = await draft(1, LEUNA, ['F01', 'F04'])
    const results = await Promise.allSettled([ops.approveOffer(db, JANA, offer.id), ops.approveOffer(db, OLE, offer.id)])
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(await count('bed_nights')).toBe(168)
  })
  it('replaces an older draft, and checks the flats and the group itself', async () => {
    const old = await draft(1, LEUNA, ['F01', 'F04'])
    await draft(1, LEUNA, ['F01', 'F07'])
    await expect(ops.approveOffer(db, JANA, old.id)).rejects.toMatchObject({ message: 'There is a newer draft of this offer.' })
    await expect(draft(1, LEUNA, ['F01'])).rejects.toMatchObject({ code: 'invalid' })
    await expect(draft(1, { ...LEUNA, departure: '2027-01-13' }, ['F01', 'F04'])).rejects.toMatchObject({ code: 'invalid' })
    await expect(draft(99, LEUNA, ['F01', 'F04'])).rejects.toMatchObject({ code: 'not_found' })
  })
})

describe('rules that live in the database', () => {
  it('refuses an overlap in plain SQL, and allows arrival on a departure day', async () => {
    const add = (from: string, to: string) => pg.query(`insert into bookings (flat_id, source, label, people, stay) values ('F03', 'desk', 'x', 1, daterange($1::date, $2::date))`, [from, to])
    await add('2027-03-01', '2027-03-08')
    await expect(add('2027-03-07', '2027-03-10')).rejects.toMatchObject({ code: '23P01' })
    await expect(add('2027-03-02', '2027-03-03')).rejects.toMatchObject({ code: '23P01' })
    await add('2027-03-08', '2027-03-10')
    await expect(pg.query(`update bookings set stay = daterange('2027-03-05', '2027-03-10') where flat_id = 'F03' and lower(stay) = '2027-03-08'`)).rejects.toMatchObject({ code: '23P01' })
  })
  it('never gives one bed to two people for the same night', async () => {
    const offer = await draft(1, LEUNA, ['F01', 'F04'])
    await ops.approveOffer(db, JANA, offer.id)
    const copy = (bed: string, night: string) => pg.query(`insert into bed_nights select booking_id, flat_id, ${bed}, ${night}, cost_centre, 0, 0, 0 from bed_nights where flat_id = 'F01' and bed = 1 and night = '2027-01-11'`)
    await expect(copy('1', 'night')).rejects.toMatchObject({ code: '23505' })
    await expect(copy('6', 'night')).rejects.toMatchObject({ code: '23503' }) // the flat has five beds
    await expect(copy('1', `date '2027-02-01'`)).rejects.toMatchObject({ code: 'CBD03' }) // departure day
  })
  it('keeps the audit list and approved offers as they are', async () => {
    const offer = await draft(1, LEUNA, ['F01', 'F04'])
    await ops.approveOffer(db, JANA, offer.id)
    for (const sql of [`update audit_log set actor = 'ole'`, 'delete from audit_log', 'truncate audit_log']) await expect(pg.query(sql)).rejects.toMatchObject({ code: 'CBD01' })
    await expect(pg.query(`update offers set letter = 'cheaper' where id = ${offer.id}`)).rejects.toMatchObject({ code: 'CBD02' })
  })
})

describe('after approval', () => {
  it('adds up invoices in SQL to exactly the offer, by month and site', async () => {
    const request = ask(6, '2027-02-15', '2027-03-12', undefined, { splitInvoices: true, costCentres: sites(['Hall A', 'gvz', 4], ['Hall B', 'gvz', 2]) })
    const offer = await draft(2, request, ['F20', 'F29'])
    await ops.approveOffer(db, JANA, offer.id)
    const invoices = await ops.listInvoices(db, JANA, offer.id)
    expect(invoices.map((i) => [i.month, i.costCentre, i.bedNights])).toEqual([['2027-02', 'Hall A', 56], ['2027-02', 'Hall B', 28], ['2027-03', 'Hall A', 44], ['2027-03', 'Hall B', 22]])
    expect(invoices.reduce((s, i) => s + i.totalCents, 0)).toBe(offer.quote.totalCents)
    expect(invoices.reduce((s, i) => s + i.taxCents, 0)).toBe(offer.quote.taxCents)
    const { rows } = await pg.query(`select tax_rate_bp, min(night)::text as first, max(night)::text as last from bed_nights group by 1 order by 1`)
    expect(rows).toEqual([{ tax_rate_bp: 500, first: '2027-02-15', last: '2027-02-28' }, { tax_rate_bp: 600, first: '2027-03-01', last: '2027-03-11' }])
  })
  it('marks cleaning once and shows no names or prices to the cleaning team', async () => {
    const [task] = await ops.listCleaning(db, MILENA)
    if (!task) throw new Error('no task')
    await ops.finishCleaning(db, MILENA, task.id)
    await ops.finishCleaning(db, JANA, task.id)
    expect((await ops.listCleaning(db, MILENA)).find((t) => t.id === task.id)?.doneBy).toBe('Milena Sommer')
    expect((await ops.listAudit(db, OLE)).filter((e) => e.action === 'cleaning done')).toHaveLength(1)
    expect(Object.keys(task).sort()).toEqual(['area', 'beds', 'doneBy', 'dueOn', 'flatId', 'flatName', 'id', 'nextArrival'])
  })
  it('keeps every role inside its rights', async () => {
    await expect(ops.getBoard(db, MILENA)).rejects.toMatchObject({ code: 'forbidden' })
    await expect(ops.listEnquiries(db, MILENA)).rejects.toMatchObject({ code: 'forbidden' })
    await expect(ops.approveOffer(db, MILENA, 1)).rejects.toMatchObject({ code: 'forbidden' })
    await expect(ops.importCalendar(db, MILENA, { flatId: 'F07', source: SAMPLE_CALENDAR, today: DEMO_DAY })).rejects.toMatchObject({ code: 'forbidden' })
    await expect(ops.listAudit(db, JANA)).rejects.toMatchObject({ code: 'forbidden' })
  })
})

describe('calendar sync', () => {
  const load = (source: string, flatId = 'F07', today = DEMO_DAY) => ops.importCalendar(db, JANA, { flatId, source, today })
  it('can run twice, and lists the clash both times', async () => {
    expect(await load(SAMPLE_CALENDAR)).toMatchObject({ added: 2, unchanged: 0, clashes: [{ uid: 'portal-7741@portal.example', clash: { arrival: '2027-02-04' } }] })
    const after = [await count('bookings'), await count('portal_events'), await count('cleaning_tasks')]
    expect(await load(SAMPLE_CALENDAR)).toMatchObject({ added: 0, moved: 0, unchanged: 2, removed: 0, clashes: [{ uid: 'portal-7741@portal.example' }] })
    expect([await count('bookings'), await count('portal_events'), await count('cleaning_tasks')]).toEqual(after)
  })
  it('moves a changed stay, removes a cancelled one, and keeps a past one', async () => {
    await load(SAMPLE_CALENDAR)
    const moved = SAMPLE_CALENDAR.replace('20270301', '20270302').replace('20270308', '20270310')
    expect(await load(moved)).toMatchObject({ moved: 1, unchanged: 1, clashes: [{}] })
    const empty = 'BEGIN:VCALENDAR\nEND:VCALENDAR'
    expect(await load(empty, 'F07', '2027-02-20')).toMatchObject({ removed: 1 }) // only the stay in March
    expect((await ops.getBoard(db, JANA)).bookings.filter((b) => b.flatId === 'F07').map((b) => b.arrival)).toEqual(['2027-01-10', '2027-02-04'])
  })
  it('solves a clash by itself once the nights are free', async () => {
    await load(SAMPLE_CALENDAR)
    await pg.query(`delete from bookings where flat_id = 'F07' and lower(stay) = '2027-02-04'`)
    expect(await load(SAMPLE_CALENDAR)).toMatchObject({ added: 1, clashes: [] })
    expect((await ops.listPortalEvents(db, JANA)).every((e) => e.state === 'booked')).toBe(true)
  })
  it('exports only nights, and ignores its own stays when a portal sends them back', async () => {
    const offer = await draft(1, LEUNA, ['F01', 'F07'])
    await ops.approveOffer(db, JANA, offer.id)
    const file = await ops.exportCalendar(db, JANA, 'F07', '20270104T080000Z')
    expect(file).toContain('SUMMARY:Not available')
    expect(file).not.toMatch(/Offer|Schkopau|Portal/)
    expect(await load(file)).toMatchObject({ added: 0, clashes: [] })
  })
  it('refuses a file that is not a calendar', async () => {
    await expect(load('<html>')).rejects.toMatchObject({ code: 'invalid' })
  })
})
