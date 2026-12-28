import type { Reading } from '../domain/reader.ts'
import type { StayRequest } from '../domain/types.ts'
import { requestSchema } from '../domain/validate.ts'

/** What the desk sees and can correct. Empty text means: not known yet. */
export interface Form {
  people: string
  arrival: string
  departure: string
  vehicles: string
  splitInvoices: boolean
  centres: { label: string; place: string; people: string }[]
}

const text = (n: number | null): string => (n === null ? '' : String(n))

export function formFrom(reading: Reading): Form {
  return {
    people: text(reading.people.value),
    arrival: reading.arrival.value ?? '',
    departure: reading.departure.value ?? '',
    vehicles: text(reading.vehicles.value),
    splitInvoices: reading.splitInvoices.value ?? false,
    centres: reading.sites.value?.map((s) => ({ label: s.label, place: s.place, people: text(s.people) })) ?? [{ label: '', place: '', people: text(reading.people.value) }],
  }
}

export function requestFrom(form: Form): { request: StayRequest; problems: null } | { request: null; problems: string[] } {
  const problems: string[] = []
  if (!form.people) problems.push('Number of people is missing.')
  if (!form.arrival) problems.push('Arrival is missing.')
  if (!form.departure) problems.push('Departure is missing.')
  if (form.centres.some((c) => !c.place)) problems.push('Work site is missing.')
  if (form.centres.length > 1 && form.centres.some((c) => !c.people)) problems.push('People per site are missing.')
  if (problems.length > 0) return { request: null, problems }
  const parsed = requestSchema.safeParse({
    people: Number(form.people),
    arrival: form.arrival,
    departure: form.departure,
    vehicles: Number(form.vehicles || 0),
    splitInvoices: form.splitInvoices && form.centres.length > 1,
    costCentres: form.centres.map((c) => ({ ...c, people: Number(form.centres.length === 1 ? form.people : c.people) })),
  })
  if (parsed.success) return { request: parsed.data, problems: null }
  return { request: null, problems: [...new Set(parsed.error.issues.map((i) => i.message))] }
}
