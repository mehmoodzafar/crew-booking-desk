import { addDays, addMonths, isoWeekMonday, isDay, nextOccurrence, makeDay, weekday, type Day, type Lang } from './dates.ts'
import { PLACES, type Place } from './places.ts'
import type { EnquiryReader, Fact, Question, Reading, ReaderInput, SiteFact, Span } from './reader.ts'

/** Reads German and English enquiries with plain rules. It never fills a gap: it asks. */
export const rulesReader: EnquiryReader = { name: 'rules', read: (input) => Promise.resolve(readWithRules(input)) }

const L = '(?<![\\p{L}\\d])' // no letter or digit before
const R = '(?![\\p{L}\\d])' // and none after

const WORDS: Record<string, number> = {
  ein: 1, eine: 1, einen: 1, einem: 1, einer: 1, eins: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, fuenf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10,
  elf: 11, zwölf: 12, zwoelf: 12, dreizehn: 13, vierzehn: 14, fünfzehn: 15, sechzehn: 16, siebzehn: 17, achtzehn: 18, neunzehn: 19, zwanzig: 20,
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
}
const NUM = `\\d{1,3}|${Object.keys(WORDS).sort((a, b) => b.length - a.length).join('|')}`
const toNumber = (text: string): number => (/^\d+$/.test(text) ? Number(text) : (WORDS[text] ?? 0))

const PERSON =
  'personen|person|leute|mann|männer|monteure|monteuren|monteur|arbeiter|arbeitern|bauarbeiter|handwerker|handwerkern|kollegen|mitarbeiter|mitarbeitern|mitarbeitende|techniker|schweißer|elektriker|gerüstbauer|rohrleitungsbauer|schlosser|maler|dachdecker|bauleiter|poliere?|vorarbeiter|fachkräfte|azubis?|helfer|ingenieure?|people|persons|workers|worker|men|guys|technicians|technician|fitters?|pipefitters?|engineers?|welders?|electricians?|scaffolders?|staff|employees|colleagues|contractors|supervisors?|foremen|foreman|installers|painters|roofers|helpers|crew members|team members'
const UNIT_STOP = 'wochen?|weeks?|nächten?|nights?|tagen?|days?|monaten?|months?|transportern?|vans?|autos?|cars?|für|for|with|mit|und|and|in|at|ab|from|von|zimmer|rooms?|wohnungen|flats?|apartments?|km|uhr'
const FILLER = `(?:(?!(?:${UNIT_STOP})${R})[\\p{L}-]+\\s+){0,2}`
const RANGE = '\\s*(?:-|–|bis|oder|to|or)\\s*'
const APPROX = 'ca\\.?|circa|etwa|ungefähr|rund|vielleicht|voraussichtlich|around|about|approximately|approx\\.?|roughly|maybe|probably|bis zu|up to|maximal|max\\.?|mindestens|at least'

const MONTHS: Record<string, number> = {
  januar: 1, jänner: 1, january: 1, jan: 1, februar: 2, february: 2, feb: 2, märz: 3, maerz: 3, march: 3, mar: 3, mrz: 3, april: 4, apr: 4, mai: 5, may: 5,
  juni: 6, june: 6, jun: 6, juli: 7, july: 7, jul: 7, august: 8, aug: 8, september: 9, sept: 9, sep: 9, oktober: 10, october: 10, okt: 10, oct: 10,
  november: 11, nov: 11, dezember: 12, december: 12, dez: 12, dec: 12,
}
const MONTH = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|')
const WEEKDAYS: Record<string, number> = {
  montag: 0, monday: 0, dienstag: 1, tuesday: 1, mittwoch: 2, wednesday: 2, donnerstag: 3, thursday: 3, freitag: 4, friday: 4, samstag: 5, sonnabend: 5, saturday: 5, sonntag: 6, sunday: 6,
}
const WEEKDAY = Object.keys(WEEKDAYS).join('|')

interface Hit {
  start: number
  end: number
  groups: Record<string, string | undefined>
}

function findAll(text: string, source: string): Hit[] {
  return [...text.matchAll(new RegExp(source, 'giu'))].map((m) => ({ start: m.index, end: m.index + m[0].length, groups: m.groups ?? {} }))
}
const span = (hit: Hit): Span => [hit.start, hit.end]
const missing = <T>(): Fact<T> => ({ value: null, state: 'missing', spans: [] })

export function readWithRules({ text, receivedOn }: ReaderInput): Reading {
  const low = text.toLowerCase()
  const lang = detectLanguage(low)
  const questions: Question[] = []
  const places = findPlaces(low)
  const people = readPeople(low, places, questions)
  const { arrival, departure } = readDates(text, low, receivedOn, lang, questions)
  const splitInvoices = readInvoiceWish(low)
  const sites = readSites(text, places, people.value, splitInvoices.value === true, questions)
  const vehicles = readVehicles(low, questions)
  if (findAll(low, `${L}(?:einzelzimmern?|single rooms?|own rooms?|eigenes zimmer)${R}`).length > 0) questions.push({ code: 'single_rooms', blocking: false })
  if (findAll(low, `${L}(?:hund|hunde|hunden|haustiere?|dogs?|pets?)${R}`).length > 0) questions.push({ code: 'pets', blocking: false })
  questions.sort((a, b) => Number(b.blocking) - Number(a.blocking))
  return { lang, people, arrival, departure, sites, vehicles, splitInvoices, reference: readReference(text), questions }
}

export function detectLanguage(low: string): Lang {
  const count = (words: string) => findAll(low, `${L}(?:${words})${R}`).length
  const de = count('wir|für|und|der|die|das|ab|bitte|brauchen|benötigen|suchen|unterkunft|nächte|wochen|mit|ist|bei|nahe|rechnung|personen|leute|monteure|vom|bis|hallo|grüße|gruß|danke')
  const en = count('we|for|and|the|from|please|need|looking|accommodation|nights|weeks|with|is|near|invoice|people|workers|until|hello|hi|regards|thanks|to|of|our')
  return en > de ? 'en' : 'de'
}

// People --------------------------------------------------------------------

interface Count extends Hit {
  low: number
  high: number
  approx: boolean
  /** Worked out from two numbers, so it does not stand in the text itself. */
  product?: boolean
}

function readPeople(low: string, places: PlaceHit[], questions: Question[]): Fact<number> {
  const counted = (hits: Hit[]): Count[] =>
    hits.map((h) => {
      const a = toNumber(h.groups.a ?? '')
      return { ...h, low: a, high: h.groups.b ? toNumber(h.groups.b) : a, approx: h.groups.approx !== undefined }
    })
  const TO = ['', '', '', 'dritt', 'viert', 'fünft', 'sechst', 'siebt', 'acht', 'neunt', 'zehnt']
  const hits = [
    ...counted(findAll(low, `${L}(?:(?<approx>${APPROX})\\s*)?(?<a>${NUM})(?:${RANGE}(?<b>${NUM}))?\\s+${FILLER}(?:${PERSON})${R}`)),
    ...counted(findAll(low, `${L}(?:wir sind|we are|there are|team of|crew of|group of|personenzahl:?|personenanzahl:?|anzahl personen:?|people:|persons:|personen:)\\s+(?!(?:an?|eine?)\\s)(?:(?<approx>${APPROX})\\s*)?(?<a>${NUM})(?:${RANGE}(?<b>${NUM}))?${R}(?!\\s*(?:${UNIT_STOP}|firma|company|bauunternehmen|small|kleine?s?)${R})`)),
    ...counted(findAll(low, `${L}(?:(?<approx>${APPROX})\\s*)?(?<a>${NUM})(?:${RANGE}(?<b>${NUM}))?\\s+(?:${'einzel'})?(?:betten|schlafplätze|single beds|beds)${R}`)),
    // "two crews of 4" are eight people.
    ...findAll(low, `${L}(?<t>${NUM})\\s+(?:trupps?|teams?|crews?|kolonnen|gruppen|groups)\\s+(?:mit|of|with|zu|à|a)\\s+(?:je\\s+|jeweils\\s+)?(?<a>${NUM})(?:\\s+(?:${PERSON}))?${R}(?:\\s+each)?`).map((h): Count => {
      const n = toNumber(h.groups.t ?? '') * toNumber(h.groups.a ?? '')
      return { ...h, low: n, high: n, approx: false, product: true }
    }).filter((h) => toNumber(h.groups.t ?? '') > 1),
    ...findAll(low, `${L}zu\\s+(?<n>${TO.filter(Boolean).join('|')})${R}`).map((h): Count => {
      const n = TO.indexOf(h.groups.n ?? '')
      return { ...h, low: n, high: n, approx: false }
    }),
  ].sort((a, b) => a.start - b.start || b.end - a.end)

  // "a man" and "one contact person" are not a head count.
  const usable = hits.filter((h, i) => !hits.slice(0, i).some((o) => o.start <= h.start && o.end >= h.end) && !/^(?:a|an|ein|eine|einen|einem|einer)\s/.test(low.slice(h.start, h.end)))
  const perSite = places.filter((p) => p.count !== null)
  const totals = usable.filter((h) => !perSite.some((p) => p.countStart === h.start))
  const siteSum = perSite.reduce((s, p) => s + (p.count ?? 0), 0)

  if (totals.length === 0) {
    if (perSite.length > 0 && perSite.length === places.length) return { value: siteSum, state: perSite.length > 1 ? 'worked_out' : 'stated', spans: perSite.flatMap((p) => p.spans) }
    questions.push({ code: 'people', blocking: true })
    return missing()
  }
  const first = totals[0]
  if (!first) return missing()
  if (first.approx || first.low !== first.high) {
    questions.push({ code: 'people_range', blocking: true, detail: first.low === first.high ? String(first.low) : `${first.low} / ${first.high}` })
    return { value: null, state: 'unclear', spans: [span(first)] }
  }
  let value = first.low
  let last = first
  let state: Fact<number>['state'] = first.product ? 'worked_out' : 'stated'
  const used: Span[] = [span(first)]
  for (const next of totals.slice(1)) {
    const gap = low.slice(last.end, next.start)
    if (/^\s*(?:,|und|and|plus|sowie|&|\+)\s*$/.test(gap)) {
      value += next.low
      state = 'worked_out'
      used.push(span(next))
      last = next
    } else if (next.low !== value && !/(?:davon|darunter|inkl|including|of whom|of them|\()\W*$/.test(low.slice(Math.max(0, next.start - 14), next.start)) && next.low > 0 && !/davon|of whom|including|\(/.test(gap)) {
      questions.push({ code: 'people_conflict', blocking: true, detail: `${value} / ${next.low}` })
      return { value: null, state: 'unclear', spans: [span(first), span(next)] }
    }
  }
  if (perSite.length > 1 && siteSum !== value) questions.push({ code: 'sites_people', blocking: true })
  return { value, state, spans: used }
}

// Dates ---------------------------------------------------------------------

interface DateHit {
  start: number
  end: number
  day: Day | null
  /** Set for a bare weekday, because "until Friday" depends on the arrival. */
  weekday: number | null
  exact: boolean
  problem?: 'vague' | 'mismatch' | 'past'
  role: 'arrival' | 'departure' | null
}

function readDates(text: string, low: string, received: Day, lang: Lang, questions: Question[]): { arrival: Fact<Day>; departure: Fact<Day> } {
  const hits = findDates(low, received, lang)
  const length = readDuration(low)
  let from = hits.find((h) => h.role === 'arrival') ?? hits.find((h) => h.role === null)
  let to = hits.find((h) => h !== from && h.role === 'departure') ?? hits.find((h) => h !== from && h.role === null && h.start > (from?.end ?? 0))
  if (!from && to && !length) {
    // "until Friday" alone says nothing about the arrival.
    from = undefined
  }
  if (!from && to && hits.length === 1 && to.role === null) [from, to] = [to, undefined]

  let arrival: Fact<Day>
  if (!from) {
    questions.push({ code: 'arrival', blocking: true })
    arrival = missing()
  } else if (from.problem || !from.day) {
    questions.push({ code: from.problem === 'mismatch' ? 'weekday_mismatch' : from.problem === 'past' ? 'arrival_past' : 'arrival_vague', blocking: true, detail: text.slice(from.start, from.end) })
    arrival = { value: null, state: 'unclear', spans: [[from.start, from.end]] }
  } else {
    arrival = { value: from.day, state: from.exact ? 'stated' : 'worked_out', spans: [[from.start, from.end]] }
    if (!from.exact) questions.push({ code: 'arrival_confirm', blocking: false, detail: from.day })
  }

  let departure: Fact<Day>
  const lengthEnd = arrival.value && length?.end ? length.end(arrival.value) : null
  if (to) {
    let day = to.day
    if (to.weekday !== null && arrival.value) day = addDays(arrival.value, ((to.weekday - weekday(arrival.value) + 6) % 7) + 1)
    else if (to.weekday !== null) day = null
    if (day && arrival.value && day <= arrival.value && !to.problem) {
      const nextYear = addMonths(day, 12)
      // "20 December to 10 January": the year change belongs to the departure.
      if (addMonths(arrival.value, 6) >= nextYear) day = nextYear
    }
    const spans: Span[] = [[to.start, to.end]]
    if (to.problem || (!day && arrival.value)) {
      questions.push({ code: to.problem === 'mismatch' ? 'weekday_mismatch' : 'departure_vague', blocking: true, detail: text.slice(to.start, to.end) })
      departure = { value: null, state: 'unclear', spans }
    } else if (day && arrival.value && day <= arrival.value) {
      questions.push({ code: 'date_order', blocking: true })
      departure = { value: null, state: 'unclear', spans }
    } else if (day && lengthEnd && lengthEnd !== day && length && !length.loose) {
      questions.push({ code: 'departure_conflict', blocking: true, detail: `${day} / ${lengthEnd}` })
      departure = { value: null, state: 'unclear', spans: [...spans, length.span] }
    } else departure = day ? { value: day, state: to.exact ? 'stated' : 'worked_out', spans } : { value: null, state: 'unclear', spans }
  } else if (length?.end === null) {
    questions.push({ code: 'departure_vague', blocking: true, detail: text.slice(...length.span) })
    departure = { value: null, state: 'unclear', spans: [length.span] }
  } else if (length) {
    departure = { value: lengthEnd, state: lengthEnd ? 'worked_out' : 'unclear', spans: [length.span] }
  } else {
    questions.push({ code: 'departure', blocking: true })
    departure = missing()
  }
  return { arrival, departure }
}

function readDuration(low: string): { span: Span; end: ((arrival: Day) => Day) | null; loose: boolean } | null {
  const UNIT = '(?<unit>wochen?|weeks?|nächten?|naechten?|nights?|tagen?|days?|monaten?|months?)'
  for (const h of findAll(low, `${L}(?:(?<approx>${APPROX})\\s*)?(?<a>${NUM})(?:${RANGE}(?<b>${NUM}))?[\\s-]+${UNIT}${R}`)) {
    const before = low.slice(Math.max(0, h.start - 30), h.start)
    if (/(?:^|\s)(?:in|alle|every|pro|per|within|innerhalb von)\s$/.test(before) || /zahlungsziel|payment|zahlbar|netto|net\s$/.test(before)) continue
    if (h.groups.approx || h.groups.b) return { span: span(h), end: null, loose: true }
    const n = toNumber(h.groups.a ?? '')
    const unit = h.groups.unit ?? ''
    const end = (arrival: Day): Day =>
      /^(?:mon)/.test(unit) ? addMonths(arrival, n) : addDays(arrival, /^w/.test(unit) ? n * 7 : n)
    // Days, weeks and months are often counted loosely, nights are not.
    return { span: span(h), end, loose: !/^n/.test(unit) }
  }
  const vague = findAll(low, `${L}(?:mehrere|einige|ein paar|several|some|a few|a couple of)\\s+(?:wochen|tage|nächte|monate|weeks|days|nights|months)${R}`)[0]
  return vague ? { span: span(vague), end: null, loose: true } : null
}

function findDates(low: string, received: Day, lang: Lang): DateHit[] {
  const year = Number(received.slice(0, 4))
  const hits: DateHit[] = []
  const add = (h: Hit, rest: Partial<DateHit>) => {
    if (hits.some((o) => h.start < o.end && o.start < h.end)) return
    hits.push({ start: h.start, end: h.end, day: null, weekday: null, exact: true, role: null, ...rest })
  }
  const build = (d: number, m: number, y?: string): Partial<DateHit> => {
    if (y) {
      const day = makeDay(y.length === 2 ? 2000 + Number(y) : Number(y), m, d)
      return !day ? { problem: 'vague' } : day < received ? { day, problem: 'past' } : { day }
    }
    const day = nextOccurrence(received, m, d)
    return day ? { day } : { problem: 'vague' }
  }

  for (const h of findAll(low, `${L}\\d{4}-\\d\\d-\\d\\d${R}`)) {
    const day = low.slice(h.start, h.end)
    add(h, isDay(day) ? (day < received ? { day, problem: 'past' } : { day }) : { problem: 'vague' })
  }
  // Short ranges that share a month: "11.-15.1.", "11 to 15 January".
  const shared = `(?<!\\d\\.\\s?)${L}(?<d1>\\d{1,2})\\.?\\s*(?:-|–|bis(?: zum)?|to|until)\\s*(?<rest>(?<d2>\\d{1,2})(?:\\.(?<m2>\\d{1,2})\\.(?<y2>\\d{4}|\\d{2})?|\\.?\\s*(?:st|nd|rd|th)?\\s*(?:of\\s+)?(?<n2>${MONTH})\\.?(?:\\s+(?<y3>\\d{4}))?))${R}`
  for (const h of findAll(low, shared)) {
    const month = h.groups.m2 ? Number(h.groups.m2) : (MONTHS[h.groups.n2 ?? ''] ?? 0)
    const y = h.groups.y2 ?? h.groups.y3
    const split = h.end - (h.groups.rest ?? '').length
    add({ ...h, end: h.start + (h.groups.d1 ?? '').length }, { ...build(Number(h.groups.d1), month, y), role: 'arrival' })
    add({ ...h, start: split }, { ...build(Number(h.groups.d2), month, y), role: 'departure' })
  }
  for (const h of findAll(low, `${L}(?<d>\\d{1,2})\\.\\s?(?<m>\\d{1,2})(?:\\.\\s?(?<y>\\d{4}|\\d{2}(?!\\d|\\.|:))?|(?=\\s|$|,))(?!\\d)`)) add(h, build(Number(h.groups.d), Number(h.groups.m), h.groups.y))
  for (const h of findAll(low, `${L}(?<a>\\d{1,2})\\/(?<b>\\d{1,2})(?:\\/(?<y>\\d{4}|\\d{2}))?${R}`)) {
    const [a, b] = [Number(h.groups.a), Number(h.groups.b)]
    // 03/04 is March or April, depending on who writes it.
    if (lang === 'en' && a <= 12 && b <= 12 && a !== b) add(h, { problem: 'vague' })
    else add(h, b > 12 ? build(b, a, h.groups.y) : build(a, b, h.groups.y))
  }
  for (const h of findAll(low, `${L}(?:anfang|mitte|ende|early|mid|late|(?:the\\s+)?(?:beginning|start|middle|end) of|im laufe des)[\\s-]+(?:${MONTH})${R}`)) add(h, { problem: 'vague' })
  for (const h of findAll(low, `${L}(?<d>\\d{1,2})(?:\\.|st|nd|rd|th)?\\s*(?:of\\s+)?(?<m>${MONTH})\\.?(?:\\s+(?<y>\\d{4}))?${R}`)) add(h, build(Number(h.groups.d), MONTHS[h.groups.m ?? ''] ?? 0, h.groups.y))
  for (const h of findAll(low, `${L}(?<m>${MONTH})\\.?\\s+(?<d>\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(?<y>\\d{4}))?${R}`)) add(h, build(Number(h.groups.d), MONTHS[h.groups.m ?? ''] ?? 0, h.groups.y))
  for (const h of findAll(low, `${L}(?:in|im|ab|from|since|seit)\\s+(?:${MONTH})${R}`)) add(h, { problem: 'vague' })
  for (const h of findAll(low, `${L}(?:kw|kalenderwoche|calendar week|cw)\\s*(?<w>\\d{1,2})${R}`)) {
    const w = Number(h.groups.w)
    let day = isoWeekMonday(year, w)
    if (day < received) day = isoWeekMonday(year + 1, w)
    add(h, w >= 1 && w <= 53 ? { day, exact: false } : { problem: 'vague' })
  }
  for (const h of findAll(low, `${L}in\\s+(?<n>${NUM})\\s+(?<u>wochen?|weeks?|tagen?|days?)${R}`)) add(h, { day: addDays(received, toNumber(h.groups.n ?? '') * (/^w/.test(h.groups.u ?? '') ? 7 : 1)), exact: false })
  for (const h of findAll(low, `${L}(?:ab sofort|sofort|heute|today|right away|immediately|asap)${R}`)) add(h, { day: received, exact: false })
  for (const h of findAll(low, `${L}(?:übermorgen|day after tomorrow)${R}`)) add(h, { day: addDays(received, 2), exact: false })
  for (const h of findAll(low, `(?<!guten )${L}(?:morgen|tomorrow)${R}`)) add(h, { day: addDays(received, 1), exact: false })
  for (const h of findAll(low, `${L}(?:nächste|kommende|next|following)[rn]?\\s+(?:woche|week|monat|month)${R}`)) add(h, { problem: 'vague' })

  for (const h of findAll(low, `${L}(?:(?<skip>übernächsten|monday after next)\\s+)?(?<w>${WEEKDAY})s?${R}`)) {
    const wanted = WEEKDAYS[h.groups.w ?? ''] ?? 0
    // "Monday, 11.01." is one date. The weekday is only a check on it.
    const named = hits.find((o) => o.start >= h.end && /^(?:,?\s*(?:den|dem|the|,)?\s*)$/.test(low.slice(h.end, o.start)))
    if (named) {
      if (named.day && !named.problem && weekday(named.day) !== wanted) {
        named.problem = 'mismatch'
        named.start = h.start
      }
      named.role ??= roleOf(low, h.start, h.end)
      continue
    }
    const after = findAll(low.slice(h.end), `^\\s*\\(?(?:in\\s+)?(?:der\\s+)?(?:kw|calendar week)\\s*\\d+`)
    if (after.length > 0) continue
    // "Friday the week after": which week depends on the reader.
    if (/^,?\s*(?:(?:in\s+)?the week after|(?:in\s+)?the following week|(?:in\s+)?der (?:woche darauf|folgewoche|darauffolgenden woche))/.test(low.slice(h.end))) {
      add(h, { problem: 'vague' })
      continue
    }
    add(h, { day: addDays(received, ((wanted - weekday(received) + 6) % 7) + 1 + (h.groups.skip ? 7 : 0)), weekday: wanted, exact: false })
  }
  for (const hit of hits) hit.role ??= roleOf(low, hit.start, hit.end)
  return hits.sort((a, b) => a.start - b.start)
}

function roleOf(low: string, start: number, end: number): DateHit['role'] {
  const before = low.slice(Math.max(0, start - 34), start)
  if (/(?:bis(?: zum| einschließlich| einschl\.| inkl\.)?|until|till|to|through|thru|–|-|abreise|auszug|departure|leaving|leave|check-?out|abreise am|ending|ends?)(?:\s+(?:am|on|is|ist|the|den|dem|zum|next|kommenden|nächsten|:))*\s*:?\s*$/u.test(before)) return 'departure'
  if (/(?:ab|von|vom|from|starting|start|beginning|beginn|am|on|arriving|arrive|arrival|anreise|einzug|check-?in|zum|dem|as of)(?:\s+(?:am|on|is|ist|the|den|dem|next|kommenden|nächsten|:))*\s*:?\s*$/u.test(before)) return 'arrival'
  if (/^\s*(?:abreise|departure|check-?out)/.test(low.slice(end))) return 'departure'
  return null
}

// Sites ---------------------------------------------------------------------

interface PlaceHit extends Hit {
  place: Place
  count: number | null
  countStart: number
  spans: Span[]
}

function findPlaces(low: string): PlaceHit[] {
  const aliases = PLACES.flatMap((place) => place.aliases.map((alias) => ({ place, alias }))).sort((a, b) => b.alias.length - a.alias.length)
  const taken: PlaceHit[] = []
  for (const { place, alias } of aliases) {
    for (const h of findAll(low, `${L}${alias.replace(/[()/.]/g, '\\$&')}(?![\\p{L}\\d])`)) {
      if (taken.some((t) => h.start < t.end && t.start < h.end)) continue
      const before = low.slice(0, h.start)
      // The sender's own town is not the work site.
      if (/(?:aus|based in|sitz in|firma in|kommen aus|company from|we are from|company in|gmbh|grüße aus|gruß aus|greetings from)\s$/u.test(before)) continue
      // "eine Halle" is a building, not the town.
      if (place.key === 'halle' && /(?:eine[rn]?|die|der|diese[rn]?|neuen?|große)\s$/.test(before)) continue
      const counted = new RegExp(`${L}(${NUM})\\s+(?:(?:${PERSON})\\s+)?(?:(?:arbeiten|sind|gehen|werden|work|working|are|go|will be|will work|davon|of them)\\s+)*(?:in|im|bei|am|an|at|auf|für|for|nach|to|on)\\s+(?:(?:der|dem|den|die|das|the|unsere[rm]?|baustelle|standort|projekt|site|project)\\s+)*$`, 'iu').exec(before)
      taken.push({ ...h, place, count: counted ? toNumber(counted[1] ?? '') : null, countStart: counted?.index ?? -1, spans: [[counted?.index ?? h.start, h.end]] })
    }
  }
  taken.sort((a, b) => a.start - b.start)
  // "airport 9 people, Schkeuditz 5 people"
  const listed = taken.flatMap((hit) => {
    const m = new RegExp(`^\\s*[:(]?\\s*(${NUM})\\s+(?:${PERSON})${R}`, 'iu').exec(low.slice(hit.end))
    return m && hit.count === null ? [{ hit, count: toNumber(m[1] ?? ''), end: hit.end + m[0].length }] : []
  })
  // The number in front of the list is the total then, not the number for one place.
  if (listed.length > 1) for (const hit of taken) Object.assign(hit, { count: null, countStart: -1, spans: [[hit.start, hit.end]] })
  if (listed.length > 1) for (const l of listed) Object.assign(l.hit, { count: l.count, countStart: l.hit.end + (low.slice(l.hit.end, l.end).match(/^\s*[:(]?\s*/)?.[0].length ?? 0), spans: [[l.hit.start, l.end]] })
  const merged: PlaceHit[] = []
  for (const hit of taken) {
    const same = merged.find((m) => m.place.key === hit.place.key || isPart(m.place, hit.place) || isPart(hit.place, m.place))
    if (!same) merged.push(hit)
    else {
      if (same.place.town && !hit.place.town) same.place = hit.place
      same.spans.push(...hit.spans)
      if (same.count === null && hit.count !== null) Object.assign(same, { count: hit.count, countStart: hit.countStart })
    }
  }
  return merged
}
/** "Leuna" next to "Chemiepark Leuna" is the same site, only less exact. */
const isPart = (town: Place, site: Place): boolean => town.town && !site.town && site.name.toLowerCase().includes(town.name.toLowerCase()) && site.key !== 'airport'

function readSites(text: string, places: PlaceHit[], people: number | null, split: boolean, questions: Question[]): Fact<SiteFact[]> {
  if (places.length === 0) {
    const named = /(?:^|\s)(?:in|nahe|bei|near|at|nach|um)\s+(?!KW|Der|Die|Das|The)([A-ZÄÖÜ][\p{L}-]{3,})/u.exec(text)
    const word = named?.[1]
    if (named && word && !(word.toLowerCase() in MONTHS) && !(word.toLowerCase() in WEEKDAYS) && !/^(?:Einzel|Unterk|Wohnung|Apartm|Accomm|Ihnen|Ihrer|Your|Once|Least|Höhe)/.test(word)) {
      const start = named.index + named[0].length - word.length
      questions.push({ code: 'site_unknown', blocking: true, detail: word })
      return { value: null, state: 'unclear', spans: [[start, start + word.length]] }
    }
    questions.push({ code: 'site', blocking: true })
    return missing()
  }
  const only = places.length === 1
  const value = places.map((p): SiteFact => ({ place: p.place.key, label: p.place.name, people: only ? people : p.count }))
  if (only && split) questions.push({ code: 'invoice_sites', blocking: false })
  if (!only && value.some((s) => s.people === null) && !questions.some((q) => q.code === 'sites_people')) questions.push({ code: 'sites_people', blocking: true })
  if (places.some((p) => p.place.town)) questions.push({ code: 'site_address', blocking: false, detail: places.filter((p) => p.place.town).map((p) => p.place.name).join(', ') })
  return { value, state: 'stated', spans: places.flatMap((p) => p.spans) }
}

// Vehicles, invoices, reference ------------------------------------------------

const VEHICLE = 'transportern?|sprinter[ns]?|bullis?|kleinbusse?n?|busse|\\p{L}*fahrzeug(?:en|e)?|autos?|pkws?|firmenwagen|wagen|vans?|cars?|vehicles?|minibus(?:es)?|pick-?ups?'
const BIG = 'lkws?|lastwagen|trucks?|lorry|lorries|anhängern?|trailers?|7,5-?tonner'
const SPACE = 'parkplätzen?|stellplätzen?|parkplatz|stellplatz|parking spaces?|parking spots?'

function readVehicles(low: string, questions: Question[]): Fact<number> {
  const none = findAll(low, `${L}(?:(?:ohne|keine?n?|no|without)\\s+(?:eigenen?\\s+|own\\s+|any\\s+|a\\s+)?(?:${VEHICLE}|${SPACE}|parking)|mit (?:der bahn|dem zug)|by train)${R}`)[0]
  if (none) return { value: 0, state: 'stated', spans: [span(none)] }
  const counted = (nouns: string) => findAll(low, `${L}(?:(?<approx>${APPROX})\\s*)?(?<a>${NUM})(?:${RANGE}(?<b>${NUM}))?\\s+(?:(?!(?:${UNIT_STOP})${R})[\\p{L}-]+\\s+){0,2}?(?:${nouns})${R}`)
  const big = findAll(low, `${L}(?:${BIG})${R}`)[0]
  if (big) questions.push({ code: 'big_vehicle', blocking: false, detail: low.slice(big.start, big.end) })
  const listed = (nouns: string) => findAll(low, `${L}(?:${nouns})\\s*:?\\s+(?<a>\\d{1,2})(?!\\d|\\.\\d)${R}`) // "Fahrzeuge: 2"
  let hits = counted(`${VEHICLE}|${BIG}`)
  for (const more of [() => listed(VEHICLE), () => counted(SPACE), () => listed(SPACE)]) if (hits.length === 0) hits = more()
  if (hits.length > 0) {
    if (hits.some((h) => h.groups.approx ?? h.groups.b)) {
      questions.push({ code: 'vehicles_unclear', blocking: false })
      return { value: null, state: 'unclear', spans: hits.map(span) }
    }
    return { value: hits.reduce((s, h) => s + toNumber(h.groups.a ?? ''), 0), state: hits.length > 1 ? 'worked_out' : 'stated', spans: hits.map(span) }
  }
  const loose = findAll(low, `${L}(?:${VEHICLE}|${SPACE}|${BIG}|parken|parking|park)${R}`)[0]
  questions.push({ code: loose ? 'vehicles_unclear' : 'vehicles', blocking: false })
  return loose ? { value: null, state: 'unclear', spans: [span(loose)] } : missing()
}

function readInvoiceWish(low: string): Fact<boolean> {
  const UNIT = '(?:baustellen?|kostenstellen?|projekt(?:en|e)?|standort(?:en|e)?|sites?|cost cent(?:re|er)s?|projects?|locations?)'
  const one = findAll(low, `${L}(?:(?:eine|nur eine|einzige|one|a single|single)\\s+(?:gemeinsame\\s+|gesamt)?(?:rechnung|invoice)|sammelrechnung|gesamtrechnung|one combined invoice)${R}(?!\\s+(?:pro|je|per|for each)\\s)`)[0]
  const split = findAll(low, `${L}(?:(?:rechnung(?:en)?|invoices?|invoicing|abrechnung|billing|bill|billed)[^.!?\\n]{0,40}?(?:getrennt|aufgeteilt|separate(?:ly)?|split|nach|pro|je|per|by|for each)\\s+(?:\\p{L}+\\s+){0,2}?${UNIT}|(?:getrennte?|separate|split)\\s+(?:rechnung(?:en)?|invoices?)[^.!?\\n]{0,30}?${UNIT}|(?:pro|je|per)\\s+${UNIT}[^.!?\\n]{0,25}?(?:rechnung|invoice))${R}`)[0]
  if (split && !/(?:keine|nicht|not|no)\s$/.test(low.slice(0, split.start))) return { value: true, state: 'stated', spans: [span(split)] }
  if (one) return { value: false, state: 'stated', spans: [span(one)] }
  return missing()
}

function readReference(text: string): Fact<string> {
  const m = /(?:Bestellnummer|Bestell-?Nr\.?|Auftragsnummer|Projektnummer|Projekt-Nr\.?|PO(?: number| no\.?)?|purchase order|order number)[:\s#]*([A-Z0-9][A-Z0-9/_-]*\d[A-Z0-9/_-]*)/i.exec(text)
  return m?.[1] ? { value: m[1], state: 'stated', spans: [[m.index, m.index + m[0].length]] } : missing()
}
