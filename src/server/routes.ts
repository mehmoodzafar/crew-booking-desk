import { z } from 'zod'
import type { Day } from '../domain/dates.ts'
import type { Db } from '../domain/db.ts'
import * as ops from '../domain/ops.ts'
import type { EnquiryReader } from '../domain/reader.ts'
import type { Actor } from '../domain/seed.ts'
import { daySchema, requestSchema } from '../domain/validate.ts'

export interface Call<P, B> {
  db: Db
  actor: Actor
  reader: EnquiryReader
  today: Day
  params: P
  body: B
}
export interface Reply {
  status: number
  body: unknown
  type?: string
}
export interface Route {
  method: 'GET' | 'POST'
  path: string
  summary: string
  roles: string
  params: z.ZodType
  body: z.ZodType | null
  bodyType: 'application/json' | 'text/calendar'
  statuses: number[]
  run(call: Call<unknown, unknown>): Promise<Reply>
}

/** One definition gives the validation, the handler and the OpenAPI entry, so they cannot drift apart. */
function route<P extends z.ZodType, B extends z.ZodType | null>(r: {
  method: Route['method']; path: string; summary: string; roles: string; params: P; body: B; bodyType?: Route['bodyType']; statuses: number[]
  run(call: Call<z.infer<P>, B extends z.ZodType ? z.infer<B> : null>): Promise<Reply>
}): Route {
  return { bodyType: 'application/json', ...r, run: r.run }
}
const ok = (body: unknown, status = 200): Reply => ({ status, body })

const none = z.object({})
const id = z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) })
const flat = z.object({ flatId: z.string().regex(/^[A-Z0-9]{1,8}$/) })
const OFFICE = 'manager, desk'

export const ROUTES: Route[] = [
  route({ method: 'GET', path: '/v1/board', summary: 'All flats and bookings', roles: OFFICE, params: none, body: null, statuses: [200], run: async (c) => ok(await ops.getBoard(c.db, c.actor)) }),
  route({ method: 'GET', path: '/v1/enquiries', summary: 'All enquiries with what was read from them', roles: OFFICE, params: none, body: null, statuses: [200], run: async (c) => ok(await ops.listEnquiries(c.db, c.actor)) }),
  route({
    method: 'POST', path: '/v1/enquiries', summary: 'Read a new enquiry', roles: OFFICE, params: none, statuses: [201],
    body: z.strictObject({ text: z.string().trim().min(1).max(4000), receivedOn: daySchema.optional() }),
    run: async (c) => ok(await ops.addEnquiry(c.db, c.actor, c.reader, { text: c.body.text, receivedOn: c.body.receivedOn ?? c.today }), 201),
  }),
  route({ method: 'GET', path: '/v1/enquiries/{id}', summary: 'One enquiry', roles: OFFICE, params: id, body: null, statuses: [200, 404], run: async (c) => ok(await ops.getEnquiry(c.db, c.actor, c.params.id)) }),
  route({ method: 'POST', path: '/v1/plans', summary: 'Find flats for a stay, with a reason for every flat that was not chosen', roles: OFFICE, params: none, body: requestSchema, statuses: [200], run: async (c) => ok(await ops.findFlats(c.db, c.actor, c.body)) }),
  route({
    method: 'POST', path: '/v1/enquiries/{id}/offers', summary: 'Draft an offer. The server sets the price, nothing is booked', roles: OFFICE, params: id, statuses: [201, 404, 409],
    body: z.strictObject({ request: requestSchema, flatIds: z.array(z.string().max(8)).min(1).max(12), lang: z.enum(['de', 'en']), letter: z.string().max(8000).optional() }),
    run: async (c) => ok(await ops.draftOffer(c.db, c.actor, { ...c.body, enquiryId: c.params.id, today: c.today }), 201),
  }),
  route({
    method: 'POST', path: '/v1/offers/{id}/approve', summary: 'Approve and book all flats, or none. 409 names the booking in the way and the next option', roles: OFFICE, params: id, body: null, statuses: [200, 404, 409],
    run: async (c) => {
      const result = await ops.approveOffer(c.db, c.actor, c.params.id)
      return ok(result, result.ok ? 200 : 409)
    },
  }),
  route({ method: 'GET', path: '/v1/offers/{id}/invoices', summary: 'Monthly invoice preview by site', roles: OFFICE, params: id, body: null, statuses: [200, 404], run: async (c) => ok(await ops.listInvoices(c.db, c.actor, c.params.id)) }),
  route({ method: 'GET', path: '/v1/cleaning-tasks', summary: 'Cleaning tasks without customer names or prices', roles: 'manager, desk, cleaning', params: none, body: null, statuses: [200], run: async (c) => ok(await ops.listCleaning(c.db, c.actor)) }),
  route({
    method: 'POST', path: '/v1/cleaning-tasks/{id}/done', summary: 'Mark a flat as clean. Sending it twice is fine', roles: 'manager, desk, cleaning', params: id, body: null, statuses: [204, 404],
    run: async (c) => {
      await ops.finishCleaning(c.db, c.actor, c.params.id)
      return ok(null, 204)
    },
  }),
  route({
    method: 'POST', path: '/v1/flats/{flatId}/calendar', summary: 'Import an iCal file from a booking portal. Safe to repeat', roles: OFFICE, params: flat, body: z.string().min(1).max(500_000), bodyType: 'text/calendar', statuses: [200, 404],
    run: async (c) => ok(await ops.importCalendar(c.db, c.actor, { flatId: c.params.flatId, source: c.body, today: c.today })),
  }),
  route({
    method: 'GET', path: '/v1/flats/{flatId}/calendar', summary: 'Export blocked nights as iCal, without names', roles: OFFICE, params: flat, body: null, statuses: [200, 404],
    run: async (c) => ({ status: 200, type: 'text/calendar; charset=utf-8', body: await ops.exportCalendar(c.db, c.actor, c.params.flatId, new Date().toISOString().replace(/[-:]|\.\d+/g, '')) }),
  }),
  route({ method: 'GET', path: '/v1/audit', summary: 'Who did what', roles: 'manager', params: none, body: null, statuses: [200], run: async (c) => ok(await ops.listAudit(c.db, c.actor)) }),
]
