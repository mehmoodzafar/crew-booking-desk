import { addMonths, monthOf, nightsOf, type Day } from './dates.ts'
import { percentOf, splitCents, type Cents } from './money.ts'
import { cityTaxRate, SETTINGS } from './settings.ts'
import type { Flat, Plan, StayRequest } from './types.ts'

/** One person, one bed, one night. Offers, invoices and city tax are all sums of these rows. */
export interface BedNight {
  flatId: string
  bed: number
  night: Day
  costCentre: number
  netCents: Cents
  taxRateBp: number
  taxCents: Cents
}

export interface CleaningShare {
  flatId: string
  costCentre: number
  netCents: Cents
}

export interface FlatPrice {
  flatId: string
  people: number
  nightCents: Cents
  rate: 'standard' | 'long'
  nights: number
  netCents: Cents
  cleaningCents: Cents
}

export interface TaxLine {
  city: string
  rateBp: number
  firstNight: Day
  lastNight: Day
  personNights: number
  cents: Cents
}

export interface Quote {
  arrival: Day
  departure: Day
  nights: number
  people: number
  flats: FlatPrice[]
  lodgingCents: Cents
  cleaningCents: Cents
  netCents: Cents
  vatRateBp: number
  vatCents: Cents
  tax: TaxLine[]
  taxCents: Cents
  totalCents: Cents
  bedNights: BedNight[]
  cleaning: CleaningShare[]
}

export type StayProblem = 'departure_before_arrival' | 'too_short' | 'too_long'

export function checkStay(arrival: Day, departure: Day): StayProblem | null {
  if (departure <= arrival) return 'departure_before_arrival'
  if (nightsOf(arrival, departure).length < SETTINGS.minimumNights) return 'too_short'
  if (departure > addMonths(arrival, SETTINGS.maximumMonths)) return 'too_long'
  return null
}

/**
 * City tax for one person and one night. Both statutes say: the price of the night including VAT,
 * divided by the people who share it, times the rate, cut to the full cent.
 * Cleaning is spread evenly over the nights, so a stay across a rate change is taxed night by night.
 */
export function cityTaxPerNight(input: { nightCents: Cents; cleaningCents: Cents; nights: number; people: number; vatBp: number; rateBp: number }): Cents {
  const cleaning = SETTINGS.cleaningInCityTaxBase ? input.cleaningCents : 0
  const top = BigInt(input.nightCents * input.nights + cleaning) * BigInt(10_000 + input.vatBp) * BigInt(input.rateBp)
  return Number(top / (BigInt(input.nights * input.people) * 100_000_000n))
}

export function priceStay(request: StayRequest, plan: Plan, flats: Flat[]): Quote {
  const problem = checkStay(request.arrival, request.departure)
  if (problem) throw new Error(`Stay cannot be priced: ${problem}`)
  const nights = nightsOf(request.arrival, request.departure)
  const vatBp = SETTINGS.lodgingVatBp
  const long = nights.length >= SETTINGS.longStayNights
  const bedNights: BedNight[] = []
  const cleaning: CleaningShare[] = []

  const prices = plan.uses.map((use): FlatPrice => {
    const flat = flats.find((f) => f.id === use.flatId)
    if (!flat) throw new Error(`Unknown flat ${use.flatId}`)
    if (use.beds.length < 1 || use.beds.length > flat.beds) throw new Error(`Flat ${flat.id} has ${flat.beds} beds, not ${use.beds.length}`)
    const nightCents = long ? flat.longNightCents : flat.nightCents
    const shares = splitCents(nightCents, use.beds.map(() => 1))
    for (const night of nights) {
      const rateBp = cityTaxRate(flat.city, night)
      const tax = cityTaxPerNight({ nightCents, cleaningCents: flat.cleaningCents, nights: nights.length, people: use.beds.length, vatBp, rateBp })
      use.beds.forEach((costCentre, i) => {
        bedNights.push({ flatId: flat.id, bed: i + 1, night, costCentre, netCents: shares[i] ?? 0, taxRateBp: rateBp, taxCents: tax })
      })
    }
    const perPerson = splitCents(flat.cleaningCents, use.beds.map(() => 1))
    for (const centre of new Set(use.beds)) {
      const net = perPerson.reduce((sum, cents, i) => (use.beds[i] === centre ? sum + cents : sum), 0)
      cleaning.push({ flatId: flat.id, costCentre: centre, netCents: net })
    }
    return { flatId: flat.id, people: use.beds.length, nightCents, rate: long ? 'long' : 'standard', nights: nights.length, netCents: nightCents * nights.length, cleaningCents: flat.cleaningCents }
  })

  const lodgingCents = sum(prices.map((p) => p.netCents))
  const cleaningCents = sum(prices.map((p) => p.cleaningCents))
  const netCents = lodgingCents + cleaningCents
  const vatCents = percentOf(netCents, vatBp)
  const tax = taxLines(bedNights, flats)
  const taxCents = sum(tax.map((t) => t.cents))
  return {
    arrival: request.arrival, departure: request.departure, nights: nights.length, people: request.people,
    flats: prices, lodgingCents, cleaningCents, netCents, vatRateBp: vatBp, vatCents, tax, taxCents,
    totalCents: netCents + vatCents + taxCents, bedNights, cleaning,
  }
}

function taxLines(rows: BedNight[], flats: Flat[]): TaxLine[] {
  const lines = new Map<string, TaxLine>()
  for (const row of rows) {
    const city = flats.find((f) => f.id === row.flatId)?.city ?? ''
    const key = `${city}|${row.taxRateBp}`
    const line = lines.get(key)
    if (!line) lines.set(key, { city, rateBp: row.taxRateBp, firstNight: row.night, lastNight: row.night, personNights: 1, cents: row.taxCents })
    else {
      line.personNights += 1
      line.cents += row.taxCents
      if (row.night < line.firstNight) line.firstNight = row.night
      if (row.night > line.lastNight) line.lastNight = row.night
    }
  }
  return [...lines.values()].sort((a, b) => a.city.localeCompare(b.city) || a.firstNight.localeCompare(b.firstNight))
}

export interface InvoiceInput {
  month: string
  costCentre: string
  bedNights: number
  lodgingCents: Cents
  cleaningCents: Cents
  taxCents: Cents
}
export interface Invoice extends InvoiceInput {
  netCents: Cents
  vatCents: Cents
  totalCents: Cents
}

/**
 * VAT is taken from the running total, so the invoices of one booking always add up to its offer.
 * Rounding each invoice alone could leave the customer with a cent that nobody can explain.
 */
export function withVat(rows: InvoiceInput[], vatBp: number): Invoice[] {
  let net = 0
  let vat = 0
  return [...rows]
    .sort((a, b) => a.month.localeCompare(b.month) || a.costCentre.localeCompare(b.costCentre))
    .map((row) => {
      const netCents = row.lodgingCents + row.cleaningCents
      net += netCents
      const vatCents = percentOf(net, vatBp) - vat
      vat += vatCents
      return { ...row, netCents, vatCents, totalCents: netCents + vatCents + row.taxCents }
    })
}

/** The same grouping the database does after approval. Used for the preview on the offer. */
export function previewInvoices(quote: Quote, labels: string[]): Invoice[] {
  const rows = new Map<string, InvoiceInput>()
  const row = (month: string, centre: number): InvoiceInput => {
    const costCentre = labels[centre] ?? labels[0] ?? ''
    const key = `${month}|${costCentre}`
    const found = rows.get(key) ?? { month, costCentre, bedNights: 0, lodgingCents: 0, cleaningCents: 0, taxCents: 0 }
    rows.set(key, found)
    return found
  }
  for (const night of quote.bedNights) {
    const target = row(monthOf(night.night), night.costCentre)
    target.bedNights += 1
    target.lodgingCents += night.netCents
    target.taxCents += night.taxCents
  }
  const last = quote.bedNights.reduce((latest, n) => (n.night > latest ? n.night : latest), '')
  for (const share of quote.cleaning) row(monthOf(last), share.costCentre).cleaningCents += share.netCents
  return withVat([...rows.values()], quote.vatRateBp)
}

const sum = (list: number[]): number => list.reduce((a, b) => a + b, 0)
