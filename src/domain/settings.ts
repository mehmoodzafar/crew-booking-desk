import type { Day } from './dates.ts'

/**
 * Every business rule that can change lives here with its source or the words "own assumption".
 * The page shows this list, so nobody has to read code to see what the price is built on.
 */
export interface CityTaxRule {
  city: string
  from: Day
  rateBp: number
  source: string
}

export const CITY_TAX: CityTaxRule[] = [
  { city: 'Leipzig', from: '2023-04-01', rateBp: 500, source: 'https://www.leipzig.de/beherbergungssteuer' },
  {
    city: 'Leipzig',
    from: '2027-03-01',
    rateBp: 600,
    source: 'https://www.l-iz.de/politik/leipzig/2026/12/der-stadtrat-tagte-beherbergungssteuer-steigt-1-marz-6-prozent-video-681966',
  },
  {
    city: 'Halle',
    from: '2025-01-01',
    rateBp: 400,
    source:
      'https://halle.de/fileadmin/Binaries/Verwaltung/Stadtpolitik_und_Ortsrecht/Satzungen_und_Verordnungen/GB_I_Finanzen_Personal/FB_Finanzen/SR_231-0_Beherbergungssteuersatzung.pdf',
  },
]

export const SETTINGS = {
  /** Own business rule of the invented company. */
  minimumNights: 4,
  /** Own business rule: from this many nights the long stay price applies to the whole stay. */
  longStayNights: 28,
  /** Section 12 (2) no. 11 UStG. */
  lodgingVatBp: 700,
  /** Leipzig FAQ 2.4 names final cleaning as part of the taxed amount. For Halle this is assumed to be the same. */
  cleaningInCityTaxBase: true,
  /** Leipzig FAQ 2.1 and section 2 of the Halle statute stop at half a year. Longer stays are not priced here. */
  maximumMonths: 6,
  /** Own business rule: look close to the site first, and only go wider when the crew does not fit. */
  searchRingsKm: [15, 25, 35],
  /** Own assumption: roads are longer than the straight line. */
  roadFactor: 1.3,
  /** Own assumption: what one kilometre per person and day is worth when two plans are compared. */
  kmWeightCents: 25,
  maximumPeople: 500,
} as const

/** The rate that is valid on the date of the night. A place without a rule here has no rate set. */
export function cityTaxRate(city: string, night: Day): number {
  let rate = 0
  let latest = ''
  for (const rule of CITY_TAX) {
    if (rule.city === city && rule.from <= night && rule.from > latest) {
      rate = rule.rateBp
      latest = rule.from
    }
  }
  return rate
}
