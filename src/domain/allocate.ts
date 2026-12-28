import { nightsBetween, overlaps, type Day } from './dates.ts'
import { kmBetween, placeByKey } from './places.ts'
import { SETTINGS } from './settings.ts'
import type { Booking, Flat, FlatUse, Plan, PlanResult, Refusal, StayRequest } from './types.ts'

/**
 * Picks whole flats for one crew. One person per bed, no strangers in the same flat.
 * Order of rules: free on every night, inside the smallest search ring that can hold the crew, as few
 * flats as possible, a space for every vehicle, then the lowest price with a small charge per kilometre.
 */

interface Candidate {
  flat: Flat
  km: number
  /** Comparable cost for one night of this flat, without the kilometres. */
  nightCents: number
}

interface Combo {
  members: number[]
  beds: number
  parking: number
  nightCents: number
  score: number
}

export function siteDistance(flat: Flat, request: StayRequest): number {
  let weighted = 0
  let people = 0
  for (const centre of request.costCentres) {
    const place = placeByKey(centre.place)
    if (!place) continue
    const weight = Math.max(centre.people, 0) || (request.costCentres.length === 1 ? 1 : 0)
    weighted += kmBetween(flat, place, SETTINGS.roadFactor) * weight
    people += weight
  }
  return people === 0 ? 0 : Math.round((weighted / people) * 10) / 10
}

export function blockingBooking(flatId: string, arrival: Day, departure: Day, bookings: Booking[]): Booking | undefined {
  return bookings
    .filter((b) => b.flatId === flatId && overlaps(b.arrival, b.departure, arrival, departure))
    .sort((a, b) => a.arrival.localeCompare(b.arrival))[0]
}

export function planStay(request: StayRequest, flats: Flat[], bookings: Booking[]): PlanResult {
  const nights = nightsBetween(request.arrival, request.departure)
  const refusals: PlanResult['refusals'] = []
  const free: Candidate[] = []
  for (const flat of flats) {
    const km = siteDistance(flat, request)
    const blocked = blockingBooking(flat.id, request.arrival, request.departure, bookings)
    if (blocked) {
      refusals.push({ flatId: flat.id, km, reason: { kind: 'booked', bookingId: blocked.id, label: blocked.label, from: blocked.arrival, to: blocked.departure } })
    } else {
      const price = nights >= SETTINGS.longStayNights ? flat.longNightCents : flat.nightCents
      free.push({ flat, km, nightCents: price + flat.cleaningCents / Math.max(nights, 1) })
    }
  }
  free.sort((a, b) => b.flat.beds - a.flat.beds || a.flat.id.localeCompare(b.flat.id))

  let ringKm = 0
  let candidates: Candidate[] = []
  let found: ReturnType<typeof search> = null
  for (const ring of SETTINGS.searchRingsKm) {
    const inside = free.filter((c) => c.km <= ring)
    const result = search(inside, request)
    // After the crew fits, a wider ring only wins when it parks every vehicle.
    if (result && (!found || missingParking(result.best, request) === 0)) [found, candidates, ringKm] = [result, inside, ring]
    if (found && missingParking(found.best, request) === 0) break
  }
  if (!found) [ringKm, candidates] = [SETTINGS.searchRingsKm.at(-1) ?? 0, free.filter((c) => c.km <= (SETTINGS.searchRingsKm.at(-1) ?? 0))]
  for (const c of free) if (!candidates.includes(c)) refusals.push({ flatId: c.flat.id, km: c.km, reason: { kind: 'too_far', km: c.km, ringKm } })

  if (!found) {
    for (const c of candidates) refusals.push({ flatId: c.flat.id, km: c.km, reason: { kind: 'no_fit' } })
    return { ringKm, plan: null, alternatives: [], refusals: sortRefusals(refusals) }
  }

  const { best, including, runnersUp } = found
  const chosen = new Set(best.members)
  candidates.forEach((c, i) => {
    if (!chosen.has(i)) refusals.push({ flatId: c.flat.id, km: c.km, reason: whyNot(best, including[i], candidates, request) })
  })
  return {
    ringKm,
    plan: toPlan(best, candidates, request),
    alternatives: runnersUp.map((c) => toPlan(c, candidates, request)),
    refusals: sortRefusals(refusals),
  }
}

const RANK: Record<Refusal['kind'], number> = { costlier: 0, parking: 1, more_flats: 2, booked: 3, no_fit: 4, too_far: 5 }
const sortRefusals = (list: PlanResult['refusals']): PlanResult['refusals'] =>
  list.sort((a, b) => RANK[a.reason.kind] - RANK[b.reason.kind] || a.km - b.km || a.flatId.localeCompare(b.flatId))

function search(candidates: Candidate[], request: StayRequest): { best: Combo; including: (Combo | undefined)[]; runnersUp: Combo[] } | null {
  // The biggest flats first give the smallest number of flats that can work.
  let count = 0
  for (let beds = 0; count < candidates.length && beds < request.people; count++) beds += candidates[count]?.flat.beds ?? 0
  if (candidates.reduce((sum, c) => sum + c.flat.beds, 0) < request.people || request.people < 1) return null

  let fallback: ReturnType<typeof bestOfSize> | null = null
  // One more flat is accepted only when it parks every vehicle.
  for (const size of [count, count + 1]) {
    if (size > request.people) break // nobody would sleep in the extra flat
    const result = bestOfSize(size, candidates, request)
    if (!result) continue
    if (missingParking(result.best, request) === 0) return result
    fallback ??= result
  }
  return fallback
}

const missingParking = (combo: Combo, request: StayRequest): number => Math.max(0, request.vehicles - combo.parking)

function better(a: Combo, b: Combo | undefined, request: StayRequest): boolean {
  if (!b) return true
  const parking = missingParking(a, request) - missingParking(b, request)
  return parking !== 0 ? parking < 0 : a.score < b.score
}

function bestOfSize(size: number, candidates: Candidate[], request: StayRequest) {
  const including: (Combo | undefined)[] = candidates.map(() => undefined)
  const top: Combo[] = []
  const members: number[] = []

  const visit = (start: number, beds: number, parking: number, cents: number): void => {
    const left = size - members.length
    if (left === 0) {
      if (beds < request.people) return
      const combo: Combo = { members: [...members], beds, parking, nightCents: cents, score: cents + travel(members, candidates, request) }
      for (const i of combo.members) if (better(combo, including[i], request)) including[i] = combo
      if (top.length < 3 || better(combo, top[2], request)) {
        top.push(combo)
        top.sort((a, b) => (better(a, b, request) ? -1 : better(b, a, request) ? 1 : 0))
        top.length = Math.min(top.length, 3)
      }
      return
    }
    for (let i = start; i <= candidates.length - left; i++) {
      const c = candidates[i]
      if (!c) return
      // Sorted by beds, so nothing after this one is bigger.
      if (beds + c.flat.beds * left < request.people) return
      members.push(i)
      visit(i + 1, beds + c.flat.beds, parking + c.flat.parking, cents + c.nightCents)
      members.pop()
    }
  }
  visit(0, 0, 0, 0)
  const [best, ...runnersUp] = top
  return best ? { best, including, runnersUp } : null
}

/** People fill the closest flat first, so the kilometre part follows who really sleeps where. */
function travel(members: number[], candidates: Candidate[], request: StayRequest): number {
  const chosen = members.map((i) => candidates[i]).filter((c) => c !== undefined).sort(byDistance)
  let left = request.people
  let cost = 0
  chosen.forEach((c, index) => {
    const reserve = chosen.length - index - 1 // every flat that is paid for gets at least one person
    const here = Math.min(c.flat.beds, left - reserve)
    left -= here
    cost += here * c.km * SETTINGS.kmWeightCents
  })
  return cost
}
const byDistance = (a: Candidate, b: Candidate): number => a.km - b.km || a.flat.id.localeCompare(b.flat.id)

function toPlan(combo: Combo, candidates: Candidate[], request: StayRequest): Plan {
  const chosen = combo.members.map((i) => candidates[i]).filter((c) => c !== undefined).sort(byDistance)
  const people = request.costCentres.flatMap((centre, index) => Array.from({ length: centre.people }, () => index))
  while (people.length < request.people) people.push(0)
  people.length = request.people

  let vehicles = request.vehicles
  let left = request.people
  const uses: FlatUse[] = chosen.map((c, index) => {
    const here = Math.min(c.flat.beds, left - (chosen.length - index - 1))
    left -= here
    const parked = Math.min(vehicles, c.flat.parking)
    vehicles -= parked
    return { flatId: c.flat.id, beds: people.splice(0, here), km: c.km, parkedVehicles: parked }
  })
  return { uses, emptyBeds: combo.beds - request.people, vehiclesWithoutSpace: vehicles }
}

function whyNot(best: Combo, withIt: Combo | undefined, candidates: Candidate[], request: StayRequest): Refusal {
  if (!withIt) return { kind: 'more_flats', flats: best.members.length + 1 }
  const missing = missingParking(withIt, request)
  if (missing > missingParking(best, request)) return { kind: 'parking', missing }
  const priceCents = Math.round(withIt.nightCents - best.nightCents)
  return {
    kind: 'costlier',
    priceCents,
    longerDrive: withIt.score - withIt.nightCents > best.score - best.nightCents,
    swapFor: best.members.filter((m) => !withIt.members.includes(m)).map((m) => candidates[m]?.flat.id ?? ''),
  }
}
