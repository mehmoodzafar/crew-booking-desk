import { planStay } from './allocate.ts'
import type { Day, Lang } from './dates.ts'
import type { Db, Tx } from './db.ts'
import { AppError, isOverlap, isRetryable } from './errors.ts'
import { parseCalendar, writeCalendar, type CalendarEvent } from './ical.ts'
import { offerLetter } from './letters.ts'
import { previewInvoices, priceStay, withVat, type Invoice, type InvoiceInput, type Quote } from './pricing.ts'
import type { EnquiryReader, Question, Reading } from './reader.ts'
import type { Actor, Role } from './seed.ts'
import type { Booking, Flat, Plan, PlanResult, StayRequest } from './types.ts'
import { checkReading, requestSchema } from './validate.ts'

/** Everything the desk can do. The browser page and the REST API call exactly these functions. */

const RIGHTS = {
  read_bookings: ['manager', 'desk'],
  write_bookings: ['manager', 'desk'],
  read_cleaning: ['manager', 'desk', 'cleaning'],
  finish_cleaning: ['manager', 'desk', 'cleaning'],
  read_audit: ['manager'],
} satisfies Record<string, Role[]>

export function demand(actor: Actor, right: keyof typeof RIGHTS): void {
  if (!(RIGHTS[right] as Role[]).includes(actor.role)) throw new AppError('forbidden', 'Your role is not allowed to do this.')
}

const audit = (tx: Tx, actor: Actor, action: string, subject: string, detail = '') =>
  tx.query('insert into audit_log (actor, action, subject, detail) values ($1, $2, $3, $4)', [actor.id, action, subject, detail])

const one = <T>(rows: T[], what: string): T => {
  const [row] = rows
  if (!row) throw new AppError('not_found', `${what} does not exist.`)
  return row
}

// Reading -------------------------------------------------------------------

const FLATS = `select id, name, area, city, lat, lng, beds, parking, night_cents as "nightCents", long_night_cents as "longNightCents", cleaning_cents as "cleaningCents" from flats order by id`
const BOOKINGS = `select id::text as id, flat_id as "flatId", label, source, people, lower(stay)::text as arrival, upper(stay)::text as departure from bookings`

export const readFlats = (tx: Tx) => tx.query<Flat>(FLATS)
export const readBookings = (tx: Tx) => tx.query<Booking>(`${BOOKINGS} order by lower(stay), flat_id`)

export interface Enquiry {
  id: number
  receivedOn: Day
  body: string
  lang: Lang
  reading: Reading
  reader: string
  status: 'open' | 'booked'
}
const ENQUIRY = `select id, received_on::text as "receivedOn", body, lang, reading, reader, status from enquiries`

export interface CleaningTask {
  id: number
  flatId: string
  flatName: string
  area: string
  dueOn: Day
  /** Milena needs the beds, not the name of the customer. */
  beds: number
  nextArrival: Day | null
  doneBy: string | null
}
export interface AuditEntry {
  id: number
  at: string
  actor: string
  action: string
  subject: string
  detail: string
}
export interface PortalEvent {
  flatId: string
  uid: string
  arrival: Day
  departure: Day
  state: 'booked' | 'clash'
  clash: Booking | null
}

export async function getBoard(db: Db, actor: Actor): Promise<{ flats: Flat[]; bookings: Booking[] }> {
  demand(actor, 'read_bookings')
  return db.transaction(async (tx) => ({ flats: await readFlats(tx), bookings: await readBookings(tx) }))
}
export async function listEnquiries(db: Db, actor: Actor): Promise<Enquiry[]> {
  demand(actor, 'read_bookings')
  return db.transaction((tx) => tx.query<Enquiry>(`${ENQUIRY} order by id`))
}
export async function getEnquiry(db: Db, actor: Actor, id: number): Promise<Enquiry> {
  demand(actor, 'read_bookings')
  return db.transaction(async (tx) => one(await tx.query<Enquiry>(`${ENQUIRY} where id = $1`, [id]), 'This enquiry'))
}
export async function listCleaning(db: Db, actor: Actor): Promise<CleaningTask[]> {
  demand(actor, 'read_cleaning')
  return db.transaction((tx) =>
    tx.query<CleaningTask>(
      `select t.id, t.flat_id as "flatId", f.name as "flatName", f.area, t.due_on::text as "dueOn", f.beds, u.name as "doneBy",
              (select min(lower(b.stay))::text from bookings b where b.flat_id = t.flat_id and lower(b.stay) >= t.due_on) as "nextArrival"
       from cleaning_tasks t join flats f on f.id = t.flat_id left join users u on u.id = t.done_by
       order by t.due_on, t.flat_id`,
    ),
  )
}
export async function listAudit(db: Db, actor: Actor): Promise<AuditEntry[]> {
  demand(actor, 'read_audit')
  return db.transaction((tx) =>
    tx.query<AuditEntry>(
      `select l.id, to_char(l.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as at, u.name as actor, l.action, l.subject, l.detail
       from audit_log l join users u on u.id = l.actor order by l.id desc limit 200`,
    ),
  )
}
export async function listPortalEvents(db: Db, actor: Actor): Promise<PortalEvent[]> {
  demand(actor, 'read_bookings')
  return db.transaction(async (tx) => {
    const rows = await tx.query<Omit<PortalEvent, 'clash' | 'state'> & { bookingId: number | null; clashId: string | null }>(
      `select flat_id as "flatId", uid, arrival::text, departure::text, booking_id as "bookingId", clash_booking_id::text as "clashId" from portal_events order by arrival, uid`,
    )
    const bookings = await readBookings(tx)
    return rows.map(({ bookingId, clashId, ...row }) => ({ ...row, state: bookingId === null ? 'clash' : 'booked', clash: bookings.find((b) => b.id === clashId) ?? null }))
  })
}

// Enquiry to draft offer --------------------------------------------------------

export async function addEnquiry(db: Db, actor: Actor, reader: EnquiryReader, input: { text: string; receivedOn: Day }): Promise<Enquiry> {
  demand(actor, 'write_bookings')
  const text = input.text.trim()
  if (text.length < 1 || text.length > 4000) throw new AppError('invalid', 'An enquiry has 1 to 4000 characters.')
  const checked = checkReading(await reader.read({ text, receivedOn: input.receivedOn }), text)
  if (!checked.ok) throw new AppError('server', 'This enquiry could not be read safely. Please enter the details by hand from one of the samples.')
  return db.transaction(async (tx) => {
    const [row] = await tx.query<{ id: number }>('insert into enquiries (received_on, body, lang, reading, reader) values ($1, $2, $3, $4::jsonb, $5) returning id', [
      input.receivedOn, text, checked.reading.lang, JSON.stringify(checked.reading), reader.name,
    ])
    await audit(tx, actor, 'enquiry added', `Enquiry ${row?.id ?? ''}`)
    return one(await tx.query<Enquiry>(`${ENQUIRY} where id = $1`, [row?.id]), 'This enquiry')
  })
}

export function checkRequest(input: unknown): StayRequest {
  const parsed = requestSchema.safeParse(input)
  if (!parsed.success) throw new AppError('invalid', parsed.error.issues.map((i) => i.message).join(' '))
  return parsed.data
}

export async function findFlats(db: Db, actor: Actor, input: unknown): Promise<PlanResult> {
  const request = checkRequest(input)
  const { flats, bookings } = await getBoard(db, actor)
  return planStay(request, flats, bookings)
}

export interface Offer {
  id: number
  enquiryId: number
  status: 'draft' | 'approved' | 'superseded'
  lang: Lang
  request: StayRequest
  plan: Plan
  quote: Quote
  letter: string
  createdBy: string
  approvedBy: string | null
}
const OFFER = `select o.id, o.enquiry_id as "enquiryId", o.status, o.lang, o.request, o.plan, o.quote, o.letter, c.name as "createdBy", a.name as "approvedBy"
  from offers o join users c on c.id = o.created_by left join users a on a.id = o.approved_by`

/** Price and invoice preview always come from here. A price sent by a client is never used. */
export function buildDraft(input: { request: StayRequest; flats: Flat[]; flatIds: string[]; lang: Lang; today: Day; questions: Question[]; reference: string | null }) {
  const chosen = input.flats.filter((f) => input.flatIds.includes(f.id))
  // No bookings here on purpose: a draft reserves nothing. Only the database decides at approval.
  const plan = planStay(input.request, chosen, []).plan
  if (!plan || plan.uses.length !== input.flatIds.length) throw new AppError('invalid', 'These flats do not fit this group.')
  const quote = priceStay(input.request, plan, chosen)
  const invoices = previewInvoices(quote, invoiceLabels(input.request))
  const letter = offerLetter({ ...input, quote, invoices, km: Object.fromEntries(plan.uses.map((u) => [u.flatId, u.km])) })
  return { plan, quote, invoices, letter }
}
/** Without a split every person belongs to the first label, so there is one invoice per month. */
export const invoiceLabels = (request: StayRequest): string[] => {
  const labels = request.costCentres.map((c) => c.label)
  return request.splitInvoices ? labels : labels.map(() => labels[0] ?? '')
}

export async function draftOffer(db: Db, actor: Actor, input: { enquiryId: number; request: unknown; flatIds: string[]; lang: Lang; today: Day; letter?: string }): Promise<Offer> {
  demand(actor, 'write_bookings')
  const request = checkRequest(input.request)
  return db.transaction(async (tx) => {
    const enquiry = one(await tx.query<Enquiry>(`${ENQUIRY} where id = $1 for update`, [input.enquiryId]), 'This enquiry')
    if (enquiry.status === 'booked') throw new AppError('conflict', 'This enquiry is already booked.')
    const questions = enquiry.reading.questions.filter((q) => !q.blocking)
    const draft = buildDraft({ request, flats: await readFlats(tx), flatIds: input.flatIds, lang: input.lang, today: input.today, questions, reference: enquiry.reading.reference.value })
    await tx.query(`update offers set status = 'superseded' where enquiry_id = $1 and status = 'draft'`, [enquiry.id])
    const [row] = await tx.query<{ id: number }>(
      `insert into offers (enquiry_id, lang, request, plan, quote, letter, created_by) values ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6, $7) returning id`,
      [enquiry.id, input.lang, JSON.stringify(request), JSON.stringify(draft.plan), JSON.stringify(draft.quote), input.letter?.trim() ? input.letter : draft.letter, actor.id],
    )
    await audit(tx, actor, 'offer drafted', `Offer ${row?.id ?? ''}`, input.flatIds.join(', '))
    return one(await tx.query<Offer>(`${OFFER} where o.id = $1`, [row?.id]), 'This offer')
  })
}

// Approval -------------------------------------------------------------------

export type Approval =
  | { ok: true; offer: Offer; bookingIds: number[] }
  | { ok: false; blockedBy: Booking[]; next: PlanResult }

/**
 * A person approves, and all flats are booked in one transaction or none are. The check for free
 * nights is the exclusion constraint in Postgres, so it also holds when two people press at once.
 */
export async function approveOffer(db: Db, actor: Actor, offerId: number): Promise<Approval> {
  demand(actor, 'write_bookings')
  for (let attempt = 1; ; attempt++) {
    try {
      return await book(db, actor, offerId)
    } catch (error) {
      if (isRetryable(error) && attempt < 4) continue
      if (!isOverlap(error)) throw error
      return explainRefusal(db, actor, offerId)
    }
  }
}

async function book(db: Db, actor: Actor, offerId: number): Promise<Approval> {
  return db.transaction(async (tx) => {
    const { enquiryId } = one(await tx.query<{ enquiryId: number }>('select enquiry_id as "enquiryId" from offers where id = $1', [offerId]), 'This offer')
    await tx.query('select 1 from enquiries where id = $1 for update', [enquiryId])
    const offer = one(await tx.query<Offer>(`${OFFER} where o.id = $1`, [offerId]), 'This offer')
    if (offer.status === 'approved') throw new AppError('conflict', `Already approved by ${offer.approvedBy ?? 'someone else'}.`)
    if (offer.status === 'superseded') throw new AppError('conflict', 'There is a newer draft of this offer.')

    const { request, quote } = offer
    const labels = invoiceLabels(request)
    const bookingIds: number[] = []
    // Always in the same order, so two approvals cannot wait for each other.
    for (const use of [...offer.plan.uses].sort((a, b) => a.flatId.localeCompare(b.flatId))) {
      const [booking] = await tx.query<{ id: number }>(
        `insert into bookings (flat_id, offer_id, source, label, people, stay) values ($1, $2, 'desk', $3, $4, daterange($5::date, $6::date)) returning id`,
        [use.flatId, offerId, `Offer ${offerId}, ${use.beds.length} people`, use.beds.length, request.arrival, request.departure],
      )
      const id = booking?.id ?? 0
      bookingIds.push(id)
      await tx.query(
        `insert into bed_nights (booking_id, flat_id, bed, night, cost_centre, net_cents, tax_rate_bp, tax_cents)
         select $1, $2, bed, night, centre, net, rate, tax from jsonb_to_recordset($3::jsonb) as r(bed int, night date, centre text, net int, rate int, tax int)`,
        [id, use.flatId, JSON.stringify(quote.bedNights.filter((n) => n.flatId === use.flatId).map((n) => ({ bed: n.bed, night: n.night, centre: labels[n.costCentre], net: n.netCents, rate: n.taxRateBp, tax: n.taxCents })))],
      )
      await tx.query(
        `insert into cleaning_shares (booking_id, cost_centre, net_cents)
         select $1, centre, sum(net) from jsonb_to_recordset($2::jsonb) as r(centre text, net int) group by centre`,
        [id, JSON.stringify(quote.cleaning.filter((c) => c.flatId === use.flatId).map((c) => ({ centre: labels[c.costCentre], net: c.netCents })))],
      )
      await tx.query('insert into cleaning_tasks (booking_id, flat_id, due_on) values ($1, $2, $3)', [id, use.flatId, request.departure])
    }
    await tx.query(`update offers set status = 'approved', approved_by = $2, approved_at = now() where id = $1`, [offerId, actor.id])
    await tx.query(`update enquiries set status = 'booked' where id = $1`, [enquiryId])
    await audit(tx, actor, 'offer approved', `Offer ${offerId}`, `Booked ${offer.plan.uses.map((u) => u.flatId).join(', ')}, ${request.arrival} to ${request.departure}`)
    return { ok: true, offer: one(await tx.query<Offer>(`${OFFER} where o.id = $1`, [offerId]), 'This offer'), bookingIds }
  })
}

async function explainRefusal(db: Db, actor: Actor, offerId: number): Promise<Approval> {
  return db.transaction(async (tx) => {
    const offer = one(await tx.query<Offer>(`${OFFER} where o.id = $1`, [offerId]), 'This offer')
    const blockedBy = await tx.query<Booking>(`${BOOKINGS} where flat_id = any($1::text[]) and stay && daterange($2::date, $3::date) order by flat_id, lower(stay)`, [
      offer.plan.uses.map((u) => u.flatId), offer.request.arrival, offer.request.departure,
    ])
    await audit(tx, actor, 'approval refused', `Offer ${offerId}`, `In the way: ${blockedBy.map((b) => `${b.flatId} ${b.arrival} to ${b.departure}`).join(', ')}`)
    return { ok: false, blockedBy, next: planStay(offer.request, await readFlats(tx), await readBookings(tx)) }
  })
}

/** A booking without an enquiry, for example taken on the phone. The same database rule applies. */
export async function bookDirect(db: Db, actor: Actor, input: { flatId: string; label: string; people: number; arrival: Day; departure: Day }): Promise<number> {
  demand(actor, 'write_bookings')
  try {
    return await db.transaction(async (tx) => {
      const flat = one(await tx.query<{ beds: number }>('select beds from flats where id = $1', [input.flatId]), 'This flat')
      if (input.people < 1 || input.people > flat.beds) throw new AppError('invalid', `This flat has ${flat.beds} single beds.`)
      if (input.departure <= input.arrival) throw new AppError('invalid', 'The departure must be after the arrival.')
      const [row] = await tx.query<{ id: number }>(`insert into bookings (flat_id, source, label, people, stay) values ($1, 'desk', $2, $3, daterange($4::date, $5::date)) returning id`, [
        input.flatId, input.label, input.people, input.arrival, input.departure,
      ])
      await tx.query('insert into cleaning_tasks (booking_id, flat_id, due_on) values ($1, $2, $3)', [row?.id, input.flatId, input.departure])
      await audit(tx, actor, 'phone booking added', `Flat ${input.flatId}`, `${input.arrival} to ${input.departure}`)
      return row?.id ?? 0
    })
  } catch (error) {
    if (isOverlap(error)) throw new AppError('conflict', 'This flat is already booked in that time.')
    throw error
  }
}

// After approval ----------------------------------------------------------------

export async function listInvoices(db: Db, actor: Actor, offerId: number): Promise<Invoice[]> {
  demand(actor, 'read_bookings')
  return db.transaction(async (tx) => {
    const { vat } = one(await tx.query<{ vat: number }>(`select (quote->>'vatRateBp')::int as vat from offers where id = $1`, [offerId]), 'This offer')
    const rows = await tx.query<InvoiceInput>(
      `select month, cost_centre as "costCentre", bed_nights as "bedNights", lodging_cents as "lodgingCents", cleaning_cents as "cleaningCents", tax_cents as "taxCents"
       from invoice_rows where offer_id = $1 order by month, cost_centre`,
      [offerId],
    )
    return withVat(rows, vat)
  })
}
export async function listOffers(db: Db, actor: Actor): Promise<Offer[]> {
  demand(actor, 'read_bookings')
  return db.transaction((tx) => tx.query<Offer>(`${OFFER} where o.status <> 'superseded' order by o.id`))
}

export async function finishCleaning(db: Db, actor: Actor, taskId: number): Promise<void> {
  demand(actor, 'finish_cleaning')
  await db.transaction(async (tx) => {
    const rows = await tx.query<{ flat_id: string }>('update cleaning_tasks set done_at = now(), done_by = $2 where id = $1 and done_at is null returning flat_id', [taskId, actor.id])
    if (rows.length === 0) {
      one(await tx.query('select 1 from cleaning_tasks where id = $1', [taskId]), 'This task')
      return // done already, so nothing to do and nothing to log
    }
    await audit(tx, actor, 'cleaning done', `Flat ${rows[0]?.flat_id ?? ''}`)
  })
}

// Calendar sync -----------------------------------------------------------------

const OWN_UID = '@crew-booking-desk.example'

export interface ImportResult {
  added: number
  moved: number
  unchanged: number
  removed: number
  clashes: PortalEvent[]
  skipped: { uid: string; reason: string }[]
}

/** Safe to run again with the same file: events are matched by their UID. Clashes are listed, never forced in. */
export async function importCalendar(db: Db, actor: Actor, input: { flatId: string; source: string; today: Day }): Promise<ImportResult> {
  demand(actor, 'write_bookings')
  let file
  try {
    file = parseCalendar(input.source)
  } catch {
    throw new AppError('invalid', 'This is not an iCal file. It should start with BEGIN:VCALENDAR.')
  }
  // Portals send our own exported stays back to us. Reading those in would make every booking clash with itself.
  const events = file.events.filter((e) => !e.uid.endsWith(OWN_UID))
  const { flatId } = input
  return db.transaction(async (tx) => {
    // One import per flat at a time.
    one(await tx.query('select 1 from flats where id = $1 for update', [flatId]), 'This flat')
    const result: ImportResult = { added: 0, moved: 0, unchanged: 0, removed: 0, clashes: [], skipped: file.skipped }
    const known = await tx.query<{ uid: string; arrival: Day; departure: Day; bookingId: number | null }>(
      `select uid, arrival::text, departure::text, booking_id as "bookingId" from portal_events where flat_id = $1`, [flatId])

    // A stay that vanished from the file was cancelled. Past stays also vanish, so those are kept.
    for (const old of known) {
      if (events.some((e) => e.uid === old.uid) || old.departure <= input.today) continue
      await tx.query('delete from portal_events where flat_id = $1 and uid = $2', [flatId, old.uid])
      if (old.bookingId !== null) await tx.query('delete from bookings where id = $1', [old.bookingId])
      result.removed += 1
    }
    for (const event of events) {
      const old = known.find((k) => k.uid === event.uid)
      if (old?.bookingId != null && old.arrival === event.arrival && old.departure === event.departure) {
        result.unchanged += 1
        continue
      }
      const clash = await placeEvent(tx, flatId, event, old?.bookingId ?? null)
      if (clash) result.clashes.push({ flatId, uid: event.uid, arrival: event.arrival, departure: event.departure, state: 'clash', clash })
      else if (old?.bookingId != null) result.moved += 1
      else result.added += 1
    }
    await audit(tx, actor, 'calendar imported', `Flat ${flatId}`, `${result.added} new, ${result.moved} moved, ${result.unchanged} unchanged, ${result.removed} removed, ${result.clashes.length} clashes`)
    return result
  })
}

/** Returns the booking in the way, or null when the stay is in. */
async function placeEvent(tx: Tx, flatId: string, event: CalendarEvent, bookingId: number | null): Promise<Booking | null> {
  const save = (booking: number | null, clash: string | null) =>
    tx.query(
      `insert into portal_events (flat_id, uid, summary, arrival, departure, booking_id, clash_booking_id) values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (flat_id, uid) do update set summary = excluded.summary, arrival = excluded.arrival, departure = excluded.departure,
         booking_id = excluded.booking_id, clash_booking_id = excluded.clash_booking_id`,
      [flatId, event.uid, event.summary, event.arrival, event.departure, booking, clash === null ? null : Number(clash)],
    )
  await tx.query('savepoint place_event')
  try {
    let id = bookingId
    if (id === null) {
      const [row] = await tx.query<{ id: number }>(
        `insert into bookings (flat_id, source, label, people, stay) select id, 'portal', 'Portal guest', beds, daterange($2::date, $3::date) from flats where id = $1 returning id`,
        [flatId, event.arrival, event.departure],
      )
      id = row?.id ?? 0
      await tx.query('insert into cleaning_tasks (booking_id, flat_id, due_on) values ($1, $2, $3)', [id, flatId, event.departure])
    } else {
      await tx.query('update bookings set stay = daterange($2::date, $3::date) where id = $1', [id, event.arrival, event.departure])
      await tx.query('update cleaning_tasks set due_on = $2 where booking_id = $1', [id, event.departure])
    }
    await save(id, null)
    await tx.query('release savepoint place_event')
    return null
  } catch (error) {
    if (!isOverlap(error)) throw error
    await tx.query('rollback to savepoint place_event')
    // The portal moved a stay onto nights we already sold: its old nights are no longer true.
    if (bookingId !== null) await tx.query('delete from bookings where id = $1', [bookingId])
    const blocker = one(await tx.query<Booking>(`${BOOKINGS} where flat_id = $1 and stay && daterange($2::date, $3::date) order by lower(stay) limit 1`, [flatId, event.arrival, event.departure]), 'The other booking')
    await save(null, blocker.id)
    return blocker
  }
}

/** Only the nights leave the house. Customer and price stay out of the file. */
export async function exportCalendar(db: Db, actor: Actor, flatId: string, stamp: string): Promise<string> {
  demand(actor, 'read_bookings')
  return db.transaction(async (tx) => {
    const flat = one(await tx.query<{ name: string }>('select name from flats where id = $1', [flatId]), 'This flat')
    const rows = await tx.query<Booking>(`${BOOKINGS} where flat_id = $1 and source = 'desk' order by lower(stay)`, [flatId])
    return writeCalendar(`Flat ${flat.name}`, rows.map((b) => ({ uid: `booking-${b.id}${OWN_UID}`, summary: 'Not available', arrival: b.arrival, departure: b.departure })), stamp)
  })
}
