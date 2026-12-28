import { readFile } from 'node:fs/promises'
import type { FastifyInstance } from 'fastify'
import { beforeEach, describe, expect, it } from 'vitest'
import { DEMO_DAY, SAMPLE_CALENDAR } from '../../src/domain/seed.ts'
import { issueForAll } from '../../src/server/access.ts'
import { buildApp, type LogLine } from '../../src/server/app.ts'
import { openApi } from '../../src/server/openapi.ts'
import { ROUTES } from '../../src/server/routes.ts'
import { ask, openWorld } from '../helpers.ts'

let app: FastifyInstance
let who: Record<string, string>
let logs: LogLine[]
beforeEach(async () => {
  const { db } = await openWorld()
  who = await issueForAll(db)
  logs = []
  app = buildApp({ db, today: () => DEMO_DAY, log: (line) => logs.push(line) })
})
const call = async (user: string | null, method: 'GET' | 'POST', url: string, body?: unknown, type = 'application/json') => {
  const res = await app.inject({ method, url, headers: { ...(user && { authorization: `Bearer ${who[user] ?? user}` }), ...(body !== undefined && { 'content-type': type }) }, ...(body !== undefined && { payload: typeof body === 'string' ? body : JSON.stringify(body) }) })
  return { status: res.statusCode, headers: res.headers, text: res.body, json: <T,>() => res.json<T>() }
}
const REQUEST = ask(8, '2027-01-11', '2027-02-01', undefined, { vehicles: 2 })

describe('REST API', () => {
  it('runs the whole flow from text to invoice', async () => {
    const created = await call('jana', 'POST', '/v1/enquiries', { text: 'Wir brauchen ab Montag für 3 Wochen Betten für 8 Monteure nahe Leuna, 2 Transporter.' })
    expect(created.status).toBe(201)
    const { id, reading } = created.json<{ id: number; reading: { people: { value: number } } }>()
    expect(reading.people.value).toBe(8)
    const plan = (await call('jana', 'POST', '/v1/plans', REQUEST)).json<{ plan: { uses: { flatId: string }[] } }>()
    const offer = await call('jana', 'POST', `/v1/enquiries/${id}/offers`, { request: REQUEST, flatIds: plan.plan.uses.map((u) => u.flatId), lang: 'de' })
    expect(offer.status).toBe(201)
    const { id: offerId, quote } = offer.json<{ id: number; quote: { totalCents: number } }>()
    expect((await call('ole', 'POST', `/v1/offers/${offerId}/approve`)).status).toBe(200)
    const invoices = (await call('jana', 'GET', `/v1/offers/${offerId}/invoices`)).json<{ totalCents: number }[]>()
    expect(invoices.reduce((s, i) => s + i.totalCents, 0)).toBe(quote.totalCents)
    expect((await call('ole', 'GET', '/v1/audit')).json<{ action: string }[]>()[0]?.action).toBe('offer approved')
  })
  it('answers 409 with the booking in the way and the next option', async () => {
    const first = (await call('jana', 'POST', '/v1/enquiries/1/offers', { request: REQUEST, flatIds: ['F01', 'F04'], lang: 'de' })).json<{ id: number }>()
    const second = (await call('jana', 'POST', '/v1/enquiries/2/offers', { request: REQUEST, flatIds: ['F01', 'F07'], lang: 'en' })).json<{ id: number }>()
    expect((await call('jana', 'POST', `/v1/offers/${first.id}/approve`)).status).toBe(200)
    const refused = await call('ole', 'POST', `/v1/offers/${second.id}/approve`)
    expect(refused.status).toBe(409)
    expect(refused.json()).toMatchObject({ ok: false, blockedBy: [{ flatId: 'F01' }], next: { refusals: expect.any(Array) as unknown } })
  })
  it('needs a valid access string and the right role', async () => {
    expect((await call(null, 'GET', '/v1/board')).status).toBe(401)
    expect((await call('cbd_wrongwrongwrongwrongwrong', 'GET', '/v1/board')).status).toBe(401)
    for (const [method, url] of [['GET', '/v1/board'], ['GET', '/v1/enquiries'], ['GET', '/v1/audit'], ['POST', '/v1/offers/1/approve']] as const) expect((await call('milena', method, url)).status).toBe(403)
    expect((await call('jana', 'GET', '/v1/audit')).status).toBe(403)
    expect((await call('milena', 'GET', '/v1/cleaning-tasks')).status).toBe(200)
  })
  it('asks for an access string on every route in the list', async () => {
    for (const r of ROUTES) expect((await call(null, r.method, r.path.replace('{id}', '1').replace('{flatId}', 'F01'))).status, r.path).toBe(401)
  })
  it.each([
    ['a stay under the minimum', { ...REQUEST, departure: '2027-01-13' }],
    ['a date that does not exist', { ...REQUEST, arrival: '2027-02-30' }],
    ['people that do not add up', { ...REQUEST, people: 9 }],
    ['an unknown place', { ...REQUEST, costCentres: [{ label: 'x', place: 'nowhere', people: 8 }] }],
    ['a text instead of a number', { ...REQUEST, people: '8' }],
    ['nothing', {}],
  ])('refuses %s with 422', async (_name, body) => {
    expect((await call('jana', 'POST', '/v1/plans', body)).status).toBe(422)
  })
  it('refuses broken input without details from inside', async () => {
    expect((await call('jana', 'POST', '/v1/plans', '{"people":')).status).toBe(400)
    expect((await call('jana', 'POST', '/v1/plans', 'x', 'application/xml')).status).toBe(415)
    expect((await call('jana', 'GET', `/v1/enquiries/${encodeURIComponent("1' or '1'='1")}`)).status).toBe(422)
    expect((await call('jana', 'GET', '/v1/enquiries/999')).status).toBe(404)
    expect((await call('jana', 'POST', '/v1/enquiries/1/offers', { request: REQUEST, flatIds: ['F01', 'F04'], lang: 'de', totalCents: 1 })).status).toBe(422)
  })
  it('imports and exports calendars as text', async () => {
    const run = () => call('jana', 'POST', '/v1/flats/F07/calendar', SAMPLE_CALENDAR, 'text/calendar')
    expect((await run()).json()).toMatchObject({ added: 2 })
    expect((await run()).json()).toMatchObject({ added: 0, unchanged: 2 })
    const file = await call('jana', 'GET', '/v1/flats/F07/calendar')
    expect(file.headers['content-type']).toContain('text/calendar')
    expect(file.text).toContain('BEGIN:VCALENDAR')
  })
  it('writes logs without personal data', async () => {
    await call('jana', 'POST', '/v1/enquiries', { text: 'Herr Mustermann, Tel. 0341 5550199, sucht 3 Betten in Halle ab Montag für 2 Wochen.' })
    await call('jana', 'GET', '/v1/enquiries/4')
    await call('jana', 'GET', '/v1/Mustermann?phone=03415550199')
    const text = JSON.stringify(logs)
    expect(text).not.toMatch(/Mustermann|5550199|cbd_|Halle/)
    expect(logs.map((l) => [l.route, l.status, l.role])).toEqual([['/v1/enquiries', 201, 'desk'], ['/v1/enquiries/:id', 200, 'desk'], ['unknown', 404, undefined]])
  })
  it('stores only the hash of an access string', async () => {
    const { db, pg } = await openWorld()
    const issued = await issueForAll(db)
    const { rows } = await pg.query<{ access_hash: string }>('select access_hash from users')
    for (const row of rows) expect(Object.values(issued)).not.toContain(row.access_hash)
  })
  it('publishes the same OpenAPI file that is in the repository', async () => {
    expect(JSON.parse(await readFile('openapi.json', 'utf8'))).toEqual(JSON.parse(JSON.stringify(openApi())))
    expect((await call(null, 'GET', '/openapi.json')).status).toBe(200)
    expect((await call(null, 'GET', '/health')).json()).toEqual({ ok: true })
  })
})
