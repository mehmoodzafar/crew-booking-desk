import { expect, it } from 'vitest'
import { readWithRules } from '../../src/domain/rules-reader.ts'
import { DEMO_DAY } from '../../src/domain/seed.ts'
import { checkReading } from '../../src/domain/validate.ts'
import { ENQUIRIES } from '../data/enquiries.ts'

it.each(ENQUIRIES.map(([text, expected], i) => ({ name: `${i + 1}: ${text.slice(0, 60)}`, text, expected })))('$name', ({ text, expected }) => {
  const r = readWithRules({ text, receivedOn: DEMO_DAY })
  expect(checkReading(r, text).ok).toBe(true)
  expect({ people: r.people.value, arrival: r.arrival.value, departure: r.departure.value, sites: r.sites.value?.map((s) => s.place) ?? null, vehicles: r.vehicles.value, split: r.splitInvoices.value }).toEqual(expected)
})
