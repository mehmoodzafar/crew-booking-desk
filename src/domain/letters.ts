import { addDays, formatDay, formatMonth, type Day, type Lang } from './dates.ts'
import { formatCents, formatRate } from './money.ts'
import type { Invoice, Quote } from './pricing.ts'
import type { Question } from './reader.ts'
import { SETTINGS } from './settings.ts'
import type { Flat, StayRequest } from './types.ts'

export const COMPANY = 'Haldenblick Quartiere'

/** What the desk asks the customer. The same words are used on the page and in the letter. */
export function questionText(q: Question, lang: Lang): string {
  const d = q.detail ?? ''
  const day = /^\d{4}-\d\d-\d\d$/.test(d) ? formatDay(d, lang) : d.split(' / ').map((x) => (/^\d{4}-\d\d-\d\d$/.test(x) ? formatDay(x, lang) : x)).join(' / ')
  const de: Record<Question['code'], string> = {
    people: 'Für wie viele Personen brauchen Sie Betten?',
    people_range: `Wie viele Personen kommen genau? (Sie schreiben: ${d})`,
    people_conflict: `Welche Personenzahl gilt? (Sie nennen: ${d})`,
    arrival: 'An welchem Tag reisen Sie an?',
    arrival_vague: `An welchem Tag genau reisen Sie an? (Sie schreiben: "${d}")`,
    arrival_confirm: `Ist die Anreise am ${day} richtig?`,
    arrival_past: `Die Anreise liegt in der Vergangenheit ("${d}"). Welches Datum meinen Sie?`,
    date_order: 'Die Abreise liegt vor der Anreise. Welche Daten sind richtig?',
    weekday_mismatch: `Wochentag und Datum passen nicht zusammen ("${d}"). Was gilt?`,
    departure: 'An welchem Tag reisen Sie ab?',
    departure_vague: `Bis zu welchem Tag genau bleiben Sie? (Sie schreiben: "${d}")`,
    departure_conflict: `Datum und Dauer ergeben zwei Abreisetage (${day}). Welcher gilt?`,
    site: 'Wo ist der Einsatzort?',
    site_unknown: `Wo genau liegt der Einsatzort "${d}"? Bitte senden Sie uns die Adresse.`,
    site_address: `Wie lautet die genaue Adresse der Baustelle in ${d}?`,
    sites_people: 'Wie viele Personen arbeiten an welchem Einsatzort?',
    vehicles: 'Mit wie vielen Fahrzeugen kommen Sie?',
    vehicles_unclear: 'Wie viele Stellplätze brauchen Sie genau?',
    big_vehicle: 'Wie lang und hoch ist das große Fahrzeug? Nicht jeder Stellplatz ist dafür geeignet.',
    invoice_sites: 'Auf welche Baustellen soll die Rechnung verteilt werden, und wie viele Personen arbeiten jeweils dort?',
    single_rooms: 'Reichen Einzelbetten, oder braucht jede Person ein eigenes Zimmer?',
    pets: 'Bringen Sie ein Tier mit? Das prüfen wir für jede Wohnung einzeln.',
  }
  const en: Record<Question['code'], string> = {
    people: 'How many people need a bed?',
    people_range: `How many people exactly? (You wrote: ${d})`,
    people_conflict: `Which number of people is right? (You mention: ${d})`,
    arrival: 'On which day do you arrive?',
    arrival_vague: `On which exact day do you arrive? (You wrote: "${d}")`,
    arrival_confirm: `Is arrival on ${day} right?`,
    arrival_past: `The arrival date is in the past ("${d}"). Which date do you mean?`,
    date_order: 'The departure is before the arrival. Which dates are right?',
    weekday_mismatch: `The weekday and the date do not match ("${d}"). Which one is right?`,
    departure: 'On which day do you leave?',
    departure_vague: `Until which exact day do you stay? (You wrote: "${d}")`,
    departure_conflict: `The date and the length give two departure days (${day}). Which one is right?`,
    site: 'Where is the work site?',
    site_unknown: `Where exactly is the work site "${d}"? Please send us the address.`,
    site_address: `What is the exact address of the site in ${d}?`,
    sites_people: 'How many people work at which site?',
    vehicles: 'How many vehicles do you bring?',
    vehicles_unclear: 'How many parking spaces do you need exactly?',
    big_vehicle: 'How long and high is the large vehicle? Not every parking space fits.',
    invoice_sites: 'Which sites should the invoice be split by, and how many people work at each?',
    single_rooms: 'Are single beds enough, or does every person need their own room?',
    pets: 'Do you bring an animal? We check that for each flat.',
  }
  return (lang === 'de' ? de : en)[q.code]
}

export interface OfferInput {
  lang: Lang
  today: Day
  request: StayRequest
  quote: Quote
  invoices: Invoice[]
  flats: Flat[]
  questions: Question[]
  reference: string | null
  km: Record<string, number>
}

export function offerLetter(o: OfferInput): string {
  const { lang, quote: q } = o
  const de = lang === 'de'
  const money = (cents: number) => formatCents(cents, lang)
  const day = (d: Day) => formatDay(d, lang)
  const flat = (id: string) => o.flats.find((f) => f.id === id)
  const lines: string[] = []
  const add = (...l: string[]) => lines.push(...l)

  add(de ? 'Guten Tag,' : 'Hello,', '')
  add(
    de
      ? `vielen Dank für Ihre Anfrage. Für ${q.people} Personen bieten wir Ihnen vom ${day(q.arrival)} bis ${day(q.departure)} (${q.nights} Nächte) an:`
      : `thank you for your enquiry. For ${q.people} people we can offer from ${day(q.arrival)} to ${day(q.departure)} (${q.nights} nights):`,
    '',
  )
  for (const p of q.flats) {
    const f = flat(p.flatId)
    if (!f) continue
    const km = new Intl.NumberFormat(de ? 'de-DE' : 'en-IE').format(o.km[f.id] ?? 0)
    add(
      de
        ? `Wohnung ${f.name}, ${f.area}: ${p.people} Einzelbetten, ${f.parking === 0 ? 'ohne Stellplatz' : f.parking === 1 ? '1 Stellplatz' : `${f.parking} Stellplätze`}, ca. ${km} km zum Einsatzort. ${money(p.nightCents)} pro Nacht für die ganze Wohnung.`
        : `Flat ${f.name}, ${f.area}: ${p.people} single beds, ${f.parking === 0 ? 'no parking' : f.parking === 1 ? '1 parking space' : `${f.parking} parking spaces`}, about ${km} km to the site. ${money(p.nightCents)} per night for the whole flat.`,
    )
  }
  add('')
  add(`${de ? 'Übernachtung' : 'Lodging'}: ${money(q.lodgingCents)}`)
  add(`${de ? 'Endreinigung' : 'Final cleaning'}: ${money(q.cleaningCents)}`)
  add(`${de ? 'Netto' : 'Net'}: ${money(q.netCents)}`)
  add(`${de ? 'Umsatzsteuer' : 'VAT'} ${formatRate(q.vatRateBp, lang)}: ${money(q.vatCents)}`)
  for (const t of q.tax) {
    if (t.cents === 0) continue
    add(
      de
        ? `Beherbergungssteuer ${t.city} ${formatRate(t.rateBp, lang)} (Nächte ${day(t.firstNight)} bis ${day(t.lastNight)}): ${money(t.cents)}`
        : `Accommodation tax ${t.city} ${formatRate(t.rateBp, lang)} (nights ${day(t.firstNight)} to ${day(t.lastNight)}): ${money(t.cents)}`,
    )
  }
  add(`${de ? 'Gesamt' : 'Total'}: ${money(q.totalCents)}`, '')

  const labels = [...new Set(o.invoices.map((i) => i.costCentre))]
  const months = [...new Set(o.invoices.map((i) => i.month))]
  const monthText = months.map((m) => formatMonth(m, lang)).join(', ')
  add(
    o.request.splitInvoices && labels.length > 1
      ? de ? `Sie erhalten pro Monat (${monthText}) je eine Rechnung für: ${labels.join(', ')}.` : `You receive one invoice per month (${monthText}) for each of: ${labels.join(', ')}.`
      : de ? `Sie erhalten eine Rechnung pro Monat (${monthText}).` : `You receive one invoice per month (${monthText}).`,
  )
  if (o.reference) add(de ? `Ihre Bestellnummer ${o.reference} steht auf jeder Rechnung.` : `Your order number ${o.reference} is printed on every invoice.`)
  if (o.questions.length > 0) {
    add('', de ? 'Bitte bestätigen Sie uns noch:' : 'Please confirm:')
    for (const q of o.questions) add(`- ${questionText(q, lang)}`)
  }
  const until = day(addDays(o.today, 3))
  add(
    '',
    de
      ? `Das Angebot gilt bis ${until}. Die Wohnungen sind erst mit unserer Bestätigung fest gebucht.`
      : `This offer is valid until ${until}. The flats are only booked once we confirm.`,
    '',
    de ? 'Freundliche Grüße' : 'Kind regards',
    COMPANY,
  )
  return lines.join('\n')
}

/** When something important is missing, the draft asks for it and offers nothing yet. */
export function questionsLetter(lang: Lang, questions: Question[]): string {
  const de = lang === 'de'
  return [
    de ? 'Guten Tag,' : 'Hello,',
    '',
    de ? 'vielen Dank für Ihre Anfrage. Damit wir Ihnen ein festes Angebot machen können, brauchen wir noch:' : 'thank you for your enquiry. To make you a firm offer we still need:',
    '',
    ...questions.map((q) => `- ${questionText(q, lang)}`),
    '',
    de ? `Unser Mindestaufenthalt beträgt ${SETTINGS.minimumNights} Nächte.` : `Our minimum stay is ${SETTINGS.minimumNights} nights.`,
    '',
    de ? 'Freundliche Grüße' : 'Kind regards',
    COMPANY,
  ].join('\n')
}
