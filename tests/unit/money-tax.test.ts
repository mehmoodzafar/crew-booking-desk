import { describe, expect, it } from 'vitest'
import { planStay } from '../../src/domain/allocate.ts'
import { addDays } from '../../src/domain/dates.ts'
import { formatCents, percentOf, splitCents } from '../../src/domain/money.ts'
import { invoiceLabels } from '../../src/domain/ops.ts'
import { checkStay, cityTaxPerNight, previewInvoices, priceStay } from '../../src/domain/pricing.ts'
import { FLATS } from '../../src/domain/seed.ts'
import { cityTaxRate } from '../../src/domain/settings.ts'
import type { Plan, StayRequest } from '../../src/domain/types.ts'
import { ask, random, sites } from '../helpers.ts'

const total = (list: number[]) => list.reduce((a, b) => a + b, 0)
const only = (flatId: string, beds: number[]): Plan => ({ uses: [{ flatId, beds, km: 1, parkedVehicles: 0 }], emptyBeds: 0, vehiclesWithoutSpace: 0 })

describe('money', () => {
  it('rounds half a cent up', () => {
    expect(percentOf(50, 700)).toBe(4) // 3.5
    expect(percentOf(49, 700)).toBe(3) // 3.43
    expect(percentOf(378_400, 700)).toBe(26_488)
  })
  it('splits an amount without losing a cent', () => {
    expect(splitCents(100, [1, 1, 1])).toEqual([34, 33, 33])
    expect(splitCents(1, [1, 1])).toEqual([1, 0])
    expect(splitCents(1000, [5, 3])).toEqual([625, 375])
    expect(() => splitCents(5, [])).toThrow()
  })
  it('splits 500 random amounts exactly', () => {
    const next = random(7)
    for (let i = 0; i < 500; i++) {
      const amount = next(500_000)
      const weights = Array.from({ length: 1 + next(8) }, () => 1 + next(9))
      expect(total(splitCents(amount, weights))).toBe(amount)
    }
  })
  it('prints amounts for both languages', () => {
    expect(formatCents(404_888, 'de').replace(/\s/g, ' ')).toBe('4.048,88 €')
    expect(formatCents(404_888, 'en')).toBe('€4,048.88')
  })
})

describe('accommodation tax', () => {
  // The two worked examples of the city of Leipzig: 55.50 for one person, 99.90 for two. Prices include VAT.
  it('matches the examples in the Leipzig FAQ', () => {
    expect(cityTaxPerNight({ nightCents: 5550, cleaningCents: 0, nights: 1, people: 1, vatBp: 0, rateBp: 500 })).toBe(277)
    expect(cityTaxPerNight({ nightCents: 9990, cleaningCents: 0, nights: 1, people: 2, vatBp: 0, rateBp: 500 })).toBe(249)
  })
  it('takes the rate of the night', () => {
    expect(cityTaxRate('Leipzig', '2023-03-31')).toBe(0)
    expect(cityTaxRate('Leipzig', '2027-02-28')).toBe(500)
    expect(cityTaxRate('Leipzig', '2027-03-01')).toBe(600)
    expect(cityTaxRate('Halle', '2027-03-01')).toBe(400)
    expect(cityTaxRate('Merseburg', '2027-03-01')).toBe(0)
  })
  it('counts VAT and a share of the cleaning in the taxed price', () => {
    // (100.00 + 40.00 / 4 nights) * 1.07 = 117.70, for two people 58.85 each, 5 percent = 2.9425
    expect(cityTaxPerNight({ nightCents: 10_000, cleaningCents: 4_000, nights: 4, people: 2, vatBp: 700, rateBp: 500 })).toBe(294)
  })
  it('shows both rates for a stay across 1 March 2027', () => {
    const quote = priceStay(ask(4, '2027-02-26', '2027-03-04', 'gvz'), only('F20', [0, 0, 0, 0]), FLATS)
    expect(quote.tax.map((t) => [t.rateBp, t.firstNight, t.lastNight, t.personNights])).toEqual([
      [500, '2027-02-26', '2027-02-28', 12],
      [600, '2027-03-01', '2027-03-03', 12],
    ])
    // (98.00 + 65.00 / 6) * 1.07 / 4 = 29.1129 per person and night
    expect(quote.tax.map((t) => t.cents)).toEqual([12 * 145, 12 * 174])
    expect(quote.totalCents).toBe(quote.netCents + quote.vatCents + quote.taxCents)
  })
})

describe('price', () => {
  it('adds up the first sample by hand', () => {
    const request = ask(8, '2027-01-11', '2027-02-01')
    const quote = priceStay(request, { uses: [...only('F01', [0, 0, 0, 0, 0]).uses, ...only('F04', [0, 0, 0]).uses], emptyBeds: 0, vehiclesWithoutSpace: 0 }, FLATS)
    expect(quote.lodgingCents).toBe(21 * (10_500 + 6_900))
    expect(quote.cleaningCents).toBe(7_500 + 5_500)
    expect([quote.netCents, quote.vatCents, quote.taxCents, quote.totalCents]).toEqual([378_400, 26_488, 0, 404_888])
  })
  it('uses the long stay price from night 28, for the whole stay', () => {
    const at = (nights: number) => priceStay(ask(5, '2027-04-01', addDays('2027-04-01', nights)), only('F01', [0, 0, 0, 0, 0]), FLATS).flats[0]
    expect(at(27)).toMatchObject({ rate: 'standard', netCents: 27 * 10_500 })
    expect(at(28)).toMatchObject({ rate: 'long', netCents: 28 * 8_900 })
  })
  it('refuses stays it has no rule for', () => {
    expect(checkStay('2027-01-11', '2027-01-14')).toBe('too_short')
    expect(checkStay('2027-01-11', '2027-01-15')).toBeNull()
    expect(checkStay('2027-01-11', '2027-07-11')).toBeNull()
    expect(checkStay('2027-01-11', '2027-07-12')).toBe('too_long')
    expect(checkStay('2027-01-11', '2027-01-11')).toBe('departure_before_arrival')
  })
  it('never puts more people into a flat than it has beds', () => {
    expect(() => priceStay(ask(5, '2027-01-11', '2027-01-20'), only('F04', [0, 0, 0, 0, 0]), FLATS)).toThrow('3 beds')
  })
  it('keeps invoices equal to the offer to the cent in 200 random stays', () => {
    const next = random(42)
    let mixed = 0
    for (let i = 0; i < 200; i++) {
      const people = 2 + next(18)
      const first = 1 + next(people - 1)
      const arrival = addDays('2027-01-05', next(120))
      const request: StayRequest = {
        people, arrival, departure: addDays(arrival, 4 + next(80)), vehicles: next(5), splitInvoices: next(3) > 0,
        costCentres: sites(['North', 'gvz', first], ['South', 'halle', people - first]),
      }
      const { plan } = planStay(request, FLATS, [])
      if (!plan) continue
      const quote = priceStay(request, plan, FLATS)
      const invoices = previewInvoices(quote, invoiceLabels(request))
      expect(total(invoices.map((v) => v.totalCents))).toBe(quote.totalCents)
      expect(total(invoices.map((v) => v.vatCents))).toBe(quote.vatCents)
      expect(total(invoices.map((v) => v.bedNights))).toBe(people * quote.nights)
      expect(quote.bedNights.every((b) => Number.isInteger(b.netCents) && Number.isInteger(b.taxCents))).toBe(true)
      if (new Set(invoices.map((v) => v.costCentre)).size === 2) mixed++
    }
    expect(mixed).toBeGreaterThan(80)
  })
})
