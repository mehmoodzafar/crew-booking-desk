/** Calendar days as 'YYYY-MM-DD'. No clock times and no time zones, because a night has neither. */
export type Day = string

const MS = 86_400_000

export function isDay(value: string): boolean {
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) return false
  const time = Date.parse(`${value}T00:00:00Z`)
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value)
}

const num = (day: Day): number => Date.parse(`${day}T00:00:00Z`) / MS
const from = (n: number): Day => new Date(n * MS).toISOString().slice(0, 10)

/** Builds a day, or null when it does not exist (31 February). */
export function makeDay(year: number, month: number, day: number): Day | null {
  const text = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  return isDay(text) ? text : null
}

export const addDays = (day: Day, count: number): Day => from(num(day) + count)
/** Nights slept between arrival and departure. The departure day itself is not a night. */
export const nightsBetween = (arrival: Day, departure: Day): number => num(departure) - num(arrival)
export const nightsOf = (arrival: Day, departure: Day): Day[] =>
  Array.from({ length: Math.max(0, nightsBetween(arrival, departure)) }, (_, i) => addDays(arrival, i))

/** 0 is Monday, 6 is Sunday. */
export const weekday = (day: Day): number => (((num(day) + 3) % 7) + 7) % 7

/** One calendar month after 31 January is the last day of February. */
export function addMonths(day: Day, count: number): Day {
  const [y = 0, m = 0, d = 0] = day.split('-').map(Number)
  const index = y * 12 + (m - 1) + count
  const year = Math.floor(index / 12)
  const month = index - year * 12 + 1
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return makeDay(year, month, Math.min(d, last)) ?? day
}

/** Monday of an ISO calendar week. Week 1 is the week with 4 January in it. */
export function isoWeekMonday(year: number, week: number): Day {
  const fourth = `${year}-01-04`
  return addDays(fourth, -weekday(fourth) + (week - 1) * 7)
}

export const overlaps = (aFrom: Day, aTo: Day, bFrom: Day, bTo: Day): boolean => aFrom < bTo && bFrom < aTo
export const monthOf = (day: Day): string => day.slice(0, 7)

export type Lang = 'de' | 'en'
const locale = (lang: Lang) => (lang === 'de' ? 'de-DE' : 'en-GB')
const at = (day: Day) => new Date(`${day}T00:00:00Z`)

export const formatDay = (day: Day, lang: Lang): string =>
  new Intl.DateTimeFormat(locale(lang), { day: lang === 'de' ? '2-digit' : 'numeric', month: lang === 'de' ? '2-digit' : 'short', year: 'numeric', timeZone: 'UTC' }).format(at(day))
export const formatShort = (day: Day, lang: Lang): string =>
  new Intl.DateTimeFormat(locale(lang), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(at(day))
export const formatMonth = (month: string, lang: Lang): string =>
  new Intl.DateTimeFormat(locale(lang), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(at(`${month}-01`))

/** A date without a year means its next occurrence, counted from the day the enquiry came in. */
export function nextOccurrence(received: Day, month: number, day: number): Day | null {
  const year = Number(received.slice(0, 4))
  for (const y of [year, year + 1]) {
    const found = makeDay(y, month, day)
    if (found && found >= received) return found
  }
  return null
}
