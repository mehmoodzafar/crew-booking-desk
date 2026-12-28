import { z } from 'zod'
import { isDay, nightsBetween } from './dates.ts'
import { placeByKey } from './places.ts'
import { checkStay } from './pricing.ts'
import type { Reading } from './reader.ts'
import { SETTINGS } from './settings.ts'

export const daySchema = z.string().refine(isDay, 'Use a real date as YYYY-MM-DD.').meta({ format: 'date', examples: ['2027-01-11'] })
const people = z.number().int().min(1).max(SETTINGS.maximumPeople)

export const requestSchema = z
  .object({
    people,
    arrival: daySchema,
    departure: daySchema,
    vehicles: z.number().int().min(0).max(20),
    splitInvoices: z.boolean(),
    costCentres: z
      .array(z.object({ label: z.string().trim().min(1).max(60), place: z.string().refine((key) => placeByKey(key) !== undefined, 'Unknown place.'), people: z.number().int().min(1).max(SETTINGS.maximumPeople) }))
      .min(1)
      .max(6),
  })
  .superRefine((r, ctx) => {
    const problem = checkStay(r.arrival, r.departure)
    if (problem === 'departure_before_arrival') ctx.addIssue({ code: 'custom', path: ['departure'], message: 'The departure must be after the arrival.' })
    if (problem === 'too_short') ctx.addIssue({ code: 'custom', path: ['departure'], message: `The minimum stay is ${SETTINGS.minimumNights} nights. This one has ${nightsBetween(r.arrival, r.departure)}.` })
    if (problem === 'too_long') ctx.addIssue({ code: 'custom', path: ['departure'], message: 'Stays over 6 months follow other tax rules. Price them by hand.' })
    if (r.costCentres.reduce((s, c) => s + c.people, 0) !== r.people) ctx.addIssue({ code: 'custom', path: ['costCentres'], message: 'The people per site must add up to the number of people.' })
    if (new Set(r.costCentres.map((c) => c.label)).size !== r.costCentres.length) ctx.addIssue({ code: 'custom', path: ['costCentres'], message: 'Every site needs its own label.' })
  })

const spans = z.array(z.tuple([z.number().int().min(0), z.number().int().min(1)])).max(20)
const fact = <T extends z.ZodType>(value: T) =>
  z
    .object({ value: value.nullable(), state: z.enum(['stated', 'worked_out', 'unclear', 'missing']), spans })
    .refine((f) => (f.state === 'missing' || f.state === 'unclear') === ((f as unknown as { value: unknown }).value === null), 'Only a missing or unclear fact has no value.')
    .refine((f) => f.state === 'missing' || f.spans.length > 0, 'Every value must point at the words it came from.')

const questionCodes = [
  'people', 'people_range', 'people_conflict', 'arrival', 'arrival_vague', 'arrival_confirm', 'arrival_past', 'date_order', 'weekday_mismatch',
  'departure', 'departure_vague', 'departure_conflict', 'site', 'site_unknown', 'site_address', 'sites_people', 'vehicles', 'vehicles_unclear',
  'big_vehicle', 'invoice_sites', 'single_rooms', 'pets',
] as const

export const readingSchema = z.object({
  lang: z.enum(['de', 'en']),
  people: fact(people),
  arrival: fact(daySchema),
  departure: fact(daySchema),
  sites: fact(z.array(z.object({ place: z.string().refine((k) => placeByKey(k) !== undefined, 'Unknown place.'), label: z.string().min(1).max(60), people: people.nullable() })).min(1).max(6)),
  vehicles: fact(z.number().int().min(0).max(20)),
  splitInvoices: fact(z.boolean()),
  reference: fact(z.string().min(1).max(40)),
  questions: z.array(z.object({ code: z.enum(questionCodes), blocking: z.boolean(), detail: z.string().max(200).optional() })).max(20),
})

/**
 * Every reader has to pass here, the rules as well as any model. It checks the shape, that each value
 * points at real words of this enquiry, and that nothing important is missing without a question.
 */
export function checkReading(raw: unknown, text: string): { ok: true; reading: Reading } | { ok: false; problems: string[] } {
  const parsed = readingSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, problems: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) }
  const r = parsed.data
  const problems: string[] = []
  for (const [name, f] of Object.entries({ people: r.people, arrival: r.arrival, departure: r.departure, sites: r.sites, vehicles: r.vehicles, splitInvoices: r.splitInvoices, reference: r.reference })) {
    for (const [start, end] of f.spans) if (end <= start || end > text.length || text.slice(start, end).trim() === '') problems.push(`${name}: points outside the text`)
  }
  if (r.arrival.value && r.departure.value && r.departure.value <= r.arrival.value) problems.push('departure: not after the arrival')
  // A number that is stated must stand in the words it points at.
  if (r.people.state === 'stated' && r.people.value !== null) {
    const words = r.people.spans.map(([a, b]) => text.slice(a, b)).join(' ')
    const digits = words.match(/\d+/g)
    if (digits && !digits.map(Number).includes(r.people.value)) problems.push('people: the number is not in the quoted words')
  }
  const blocking = r.questions.some((q) => q.blocking)
  for (const [name, f] of Object.entries({ people: r.people, arrival: r.arrival, departure: r.departure, sites: r.sites })) {
    if (f.value === null && !blocking) problems.push(`${name}: missing, but no question asks for it`)
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, reading: r }
}
