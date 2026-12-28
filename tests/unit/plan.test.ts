import { describe, expect, it } from 'vitest'
import { planStay } from '../../src/domain/allocate.ts'
import { addDays, overlaps } from '../../src/domain/dates.ts'
import { FLATS, SEED_BOOKINGS } from '../../src/domain/seed.ts'
import type { Flat, StayRequest } from '../../src/domain/types.ts'
import { ask, random, sites } from '../helpers.ts'

const flat = (id: string, beds: number, more: Partial<Flat> = {}): Flat => ({ id, name: id, area: '', city: 'Leuna', lat: 51.31, lng: 12, beds, parking: 1, nightCents: beds * 2000, longNightCents: beds * 1700, cleaningCents: 5000, ...more })
const ids = (r: ReturnType<typeof planStay>) => r.plan?.uses.map((u) => u.flatId).sort()

describe('choosing flats', () => {
  it('uses as few flats as possible, even when small ones are cheaper', () => {
    const list = [flat('A', 2, { nightCents: 1000 }), flat('B', 2, { nightCents: 1000 }), flat('C', 4)]
    expect(ids(planStay(ask(4, '2027-01-11', '2027-01-18'), list, []))).toEqual(['C'])
  })
  it('takes the cheaper of two equal flats, and the closer one at the same price', () => {
    expect(ids(planStay(ask(3, '2027-01-11', '2027-01-18'), [flat('A', 3), flat('B', 3, { nightCents: 5000 })], []))).toEqual(['B'])
    expect(ids(planStay(ask(3, '2027-01-11', '2027-01-18'), [flat('A', 3, { lat: 51.36 }), flat('B', 3)], []))).toEqual(['B'])
  })
  it('says which booking is in the way, and allows arrival on the departure day', () => {
    const booking = { id: '9', flatId: 'A', label: 'Crew', source: 'desk' as const, people: 3, arrival: '2027-01-04', departure: '2027-01-12' }
    const blocked = planStay(ask(3, '2027-01-11', '2027-01-18'), [flat('A', 3)], [booking])
    expect(blocked.plan).toBeNull()
    expect(blocked.refusals[0]?.reason).toMatchObject({ kind: 'booked', bookingId: '9' })
    expect(ids(planStay(ask(3, '2027-01-12', '2027-01-18'), [flat('A', 3)], [booking]))).toEqual(['A'])
  })
  it('takes one more flat when that is the only way to park every van', () => {
    const list = [flat('A', 4, { parking: 0 }), flat('B', 3, { parking: 1 }), flat('C', 3, { parking: 1 })]
    expect(ids(planStay(ask(4, '2027-01-11', '2027-01-18', undefined, { vehicles: 2 }), list, []))).toEqual(['B', 'C'])
    const short = planStay(ask(4, '2027-01-11', '2027-01-18', undefined, { vehicles: 5 }), list, [])
    expect([ids(short), short.plan?.vehiclesWithoutSpace]).toEqual([['A'], 5]) // two flats would not solve it either
  })
  it('only searches further away when the crew does not fit close by', () => {
    const list = [flat('NEAR', 2), flat('FAR', 6, { lat: 51.44 })]
    expect(planStay(ask(2, '2027-01-11', '2027-01-18'), list, [])).toMatchObject({ ringKm: 15, refusals: [{ flatId: 'FAR', reason: { kind: 'too_far' } }] })
    expect(planStay(ask(6, '2027-01-11', '2027-01-18'), list, [])).toMatchObject({ ringKm: 25, plan: { uses: [{ flatId: 'FAR' }] } })
  })
  it('gives every person exactly one bed in 300 random groups, never in a taken flat', () => {
    const next = random(11)
    let planned = 0
    for (let i = 0; i < 300; i++) {
      const people = 1 + next(24)
      const other = people > 1 ? next(people) : 0
      const arrival = addDays('2027-01-05', next(70))
      const request: StayRequest = {
        people, arrival, departure: addDays(arrival, 4 + next(40)), vehicles: next(6), splitInvoices: true,
        costCentres: other > 0 ? sites(['A', 'halle', people - other], ['B', 'schkeuditz', other]) : sites(['A', 'gvz', people]),
      }
      const result = planStay(request, FLATS, SEED_BOOKINGS)
      const seen = new Set([...(result.plan?.uses ?? []).map((u) => u.flatId), ...result.refusals.map((r) => r.flatId)])
      expect(seen.size).toBe(FLATS.length) // every flat is either chosen or has a reason
      if (!result.plan) continue
      planned++
      const beds = result.plan.uses.flatMap((u) => u.beds)
      expect(beds).toHaveLength(people)
      request.costCentres.forEach((c, n) => expect(beds.filter((b) => b === n)).toHaveLength(c.people))
      for (const use of result.plan.uses) {
        const f = FLATS.find((x) => x.id === use.flatId)
        expect(use.beds.length).toBeGreaterThan(0)
        expect(use.beds.length).toBeLessThanOrEqual(f?.beds ?? 0)
        expect(SEED_BOOKINGS.some((b) => b.flatId === use.flatId && overlaps(b.arrival, b.departure, request.arrival, request.departure))).toBe(false)
      }
      // No plan with one flat less could hold the crew, unless a van needed the space.
      const biggest = result.refusals.filter((r) => r.reason.kind !== 'booked' && r.km <= result.ringKm).map((r) => FLATS.find((f) => f.id === r.flatId)?.beds ?? 0)
      const all = [...biggest, ...result.plan.uses.map((u) => FLATS.find((f) => f.id === u.flatId)?.beds ?? 0)].sort((a, b) => b - a)
      const fewer = all.slice(0, result.plan.uses.length - 1).reduce((a, b) => a + b, 0)
      if (request.vehicles === 0) expect(fewer).toBeLessThan(people)
    }
    expect(planned).toBeGreaterThan(200)
  })
})
