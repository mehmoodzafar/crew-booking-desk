import type { Day } from './dates.ts'
import type { Cents } from './money.ts'

export interface Flat {
  id: string
  name: string
  area: string
  city: string
  lat: number
  lng: number
  beds: number
  parking: number
  /** Net price for the whole flat and one night. */
  nightCents: Cents
  /** Net price for the whole flat and one night on a long stay. */
  longNightCents: Cents
  /** Net price for the final cleaning, once per stay. */
  cleaningCents: Cents
}

export interface Booking {
  id: string
  flatId: string
  label: string
  source: 'desk' | 'portal'
  people: number
  arrival: Day
  departure: Day
}

/** People who work at one place and end up on one invoice when invoices are split. */
export interface CostCentre {
  label: string
  place: string
  people: number
}

/** What the planner needs. Everything in here was read from the text or typed by the desk. */
export interface StayRequest {
  people: number
  arrival: Day
  departure: Day
  vehicles: number
  splitInvoices: boolean
  costCentres: CostCentre[]
}

export interface FlatUse {
  flatId: string
  /** One entry per person, in bed order: the index of that person's cost centre. */
  beds: number[]
  km: number
  parkedVehicles: number
}

export interface Plan {
  uses: FlatUse[]
  emptyBeds: number
  /** Vans that find no space at the chosen flats. */
  vehiclesWithoutSpace: number
}

export type Refusal =
  | { kind: 'booked'; bookingId: string; label: string; from: Day; to: Day }
  | { kind: 'too_far'; km: number; ringKm: number }
  | { kind: 'more_flats'; flats: number }
  | { kind: 'parking'; missing: number }
  | { kind: 'costlier'; priceCents: Cents; longerDrive: boolean; swapFor: string[] }
  | { kind: 'no_fit' }

export interface PlanResult {
  /** How far from the site the search had to go. */
  ringKm: number
  plan: Plan | null
  alternatives: Plan[]
  refusals: { flatId: string; km: number; reason: Refusal }[]
}
