import { describe, expect, it } from 'vitest'
import { modelReader } from '../../src/domain/model-reader.ts'
import { questionsLetter, questionText } from '../../src/domain/letters.ts'
import { readWithRules, rulesReader } from '../../src/domain/rules-reader.ts'
import { DEMO_DAY, SAMPLES } from '../../src/domain/seed.ts'
import { checkReading } from '../../src/domain/validate.ts'

// The demo day is Monday, 4 January 2027.
const read = (text: string) => {
  const reading = readWithRules({ text, receivedOn: DEMO_DAY })
  const checked = checkReading(reading, text)
  expect(checked, JSON.stringify(checked)).toMatchObject({ ok: true })
  return reading
}
const short = (text: string) => {
  const r = read(text)
  return { people: r.people.value, from: r.arrival.value, to: r.departure.value, sites: r.sites.value?.map((s) => s.place), vans: r.vehicles.value, split: r.splitInvoices.value, ask: r.questions.filter((q) => q.blocking).map((q) => q.code) }
}

describe('rules reader', () => {
  it('reads the sentence from the brief and points at the words', () => {
    const text = 'Hallo, wir brauchen ab Montag für 3 Wochen Unterkunft für 8 Monteure nahe Chemiepark Leuna, 2 Transporter, Rechnung bitte getrennt nach Baustelle.'
    const r = read(text)
    expect(short(text)).toEqual({ people: 8, from: '2027-01-11', to: '2027-02-01', sites: ['chemiepark-leuna'], vans: 2, split: true, ask: [] })
    expect(r.people.spans.map(([a, b]) => text.slice(a, b))).toEqual(['8 Monteure'])
    expect([r.lang, r.people.state, r.arrival.state]).toEqual(['de', 'stated', 'worked_out'])
    expect(r.questions.map((q) => q.code)).toEqual(['arrival_confirm', 'invoice_sites'])
  })
  it('splits the people by site when the text does', () => {
    expect(read(SAMPLES[0]?.text ?? '').sites.value).toMatchObject([{ place: 'chemiepark-leuna', people: 5 }, { place: 'schkopau', people: 3 }])
    expect(short('4 Leute in Halle und 6 in Merseburg, 1.2. bis 20.2.')).toMatchObject({ people: 10, sites: ['halle', 'merseburg'], ask: [] })
    expect(short('Wir sind 9 Mann, 4 Leute in Halle und 6 in Merseburg, 1.2. bis 20.2.').ask).toEqual(['sites_people'])
    expect(short('Baustellen in Halle und Merseburg, 7 Personen, 1.2. bis 20.2.').ask).toEqual(['sites_people'])
  })
  it.each([
    ['vom 11.01. bis 29.01.2027', '2027-01-11', '2027-01-29'],
    ['11.-22.1.', '2027-01-11', '2027-01-22'],
    ['from 8 February to 5 March', '2027-02-08', '2027-03-05'],
    ['from February 8th until March 5th, 2027', '2027-02-08', '2027-03-05'],
    ['8 to 26 February', '2027-02-08', '2027-02-26'],
    ['2027-02-08 to 2027-02-26', '2027-02-08', '2027-02-26'],
    ['ab Montag, den 18.01. für 10 Nächte', '2027-01-18', '2027-01-28'],
    ['ab Mittwoch bis Freitag', '2027-01-06', '2027-01-08'],
    ['ab KW 5 für 2 Wochen', '2027-02-01', '2027-02-15'],
    ['from tomorrow for a month', '2027-01-05', '2027-02-05'],
    ['Anreise 20.12., Abreise 10.01.', '2027-12-20', '2028-01-10'],
  ])('reads "%s"', (dates, from, to) => {
    expect(short(`4 people in Leipzig ${dates}.`)).toMatchObject({ from, to, ask: [] })
  })
  it.each([
    ['ab Anfang Februar für 3 Wochen', 'arrival_vague'],
    ['from 03/04 for 2 weeks please, thank you', 'arrival_vague'],
    ['ab Montag für 2 bis 3 Wochen', 'departure_vague'],
    ['ab Dienstag, 11.01.2027 für 2 Wochen', 'weekday_mismatch'],
    ['ab 11.01.2027', 'departure'],
    ['vom 11.01. bis 20.01., also 3 Nächte', 'departure_conflict'],
    ['vom 02.01.2027 bis 20.01.2027', 'arrival_past'],
    ['ab 31.02. für 2 Wochen', 'arrival_vague'],
  ])('asks instead of guessing for "%s"', (dates, code) => {
    expect(short(`For our site we need beds, 4 people in Leipzig ${dates}.`).ask).toContain(code)
  })
  it.each([
    ['ca. 8 Monteure', null, 'people_range'],
    ['5-6 workers', null, 'people_range'],
    ['4 Monteure und 2 Bauleiter', 6, null],
    ['8 Personen, davon 2 Bauleiter', 8, null],
    ['ein Team, wir sind zu sechst', 6, null],
    ['twelve scaffolders', 12, null],
    ['unsere Leute', null, 'people'],
  ])('counts "%s"', (text, people, code) => {
    const r = short(`${text}, Halle, 1.2. bis 20.2.`)
    expect([r.people, r.ask]).toEqual([people, code ? [code] : []])
  })
  it.each([
    ['ohne Fahrzeuge', 0], ['2 Sprinter und 1 PKW', 3], ['with one van', 1], ['3 Parkplätze', 3], ['wir haben Autos', null], ['', null],
  ])('counts vehicles in "%s"', (text, vans) => {
    expect(short(`5 Leute, Halle, 1.2. bis 20.2., ${text}`).vans).toBe(vans)
  })
  it('knows the site from the home town of the sender, and asks for places it does not know', () => {
    expect(short('Wir kommen aus Halle und arbeiten in Schkeuditz, 3 Leute, 1.2. bis 9.2.').sites).toEqual(['schkeuditz'])
    expect(short('3 Leute in Grimma, 1.2. bis 9.2.').ask).toEqual(['site_unknown'])
  })
  it('reads invoice wishes and an order number', () => {
    expect(short('one invoice per site please, 3 people Halle').split).toBe(true)
    expect(short('separate invoices by cost centre, 3 people Halle').split).toBe(true)
    expect(short('bitte nur eine Rechnung, 3 Personen Halle').split).toBe(false)
    expect(read('3 people Halle, PO number AB-1234').reference.value).toBe('AB-1234')
  })
  it('has a German and an English text for every question, without invented answers', () => {
    const { questions } = read(SAMPLES[2]?.text ?? '')
    expect(questions.map((q) => q.code)).toEqual(['people_range', 'arrival_vague', 'departure_vague', 'site_address', 'vehicles_unclear'])
    for (const q of questions) expect(questionText(q, 'de')).not.toBe(questionText(q, 'en'))
    expect(questionsLetter('de', questions)).toContain('"Anfang Februar"')
  })
})

describe('check for every reader', () => {
  const text = SAMPLES[1]?.text ?? ''
  const good = readWithRules({ text, receivedOn: DEMO_DAY })
  it.each([
    ['an invented number', { ...good, people: { ...good.people, value: 9 } }],
    ['words outside the text', { ...good, people: { ...good.people, spans: [[9000, 9010]] } }],
    ['a date that does not exist', { ...good, arrival: { ...good.arrival, value: '2027-02-30' } }],
    ['a value without a source', { ...good, vehicles: { value: 1, state: 'stated', spans: [] } }],
    ['a gap without a question', { ...good, arrival: { value: null, state: 'missing', spans: [] } }],
    ['an unknown place', { ...good, sites: { ...good.sites, value: [{ place: 'atlantis', label: 'Atlantis', people: 6 }] } }],
    ['no object at all', 'Sure, here is the JSON'],
  ])('rejects %s', (_name, raw) => {
    expect(checkReading(raw, text).ok).toBe(false)
  })
  it('lets the rules answer when a fake model client is wrong, and uses it when it is right', async () => {
    const rejected: string[][] = []
    const wrong = modelReader({ complete: () => Promise.resolve({ ...good, people: { ...good.people, value: 60 } }) }, (p) => rejected.push(p))
    expect(await wrong.read({ text, receivedOn: DEMO_DAY })).toEqual(await rulesReader.read({ text, receivedOn: DEMO_DAY }))
    expect(rejected).toHaveLength(1)
    const broken = modelReader({ complete: () => Promise.reject(new Error('offline')) })
    expect((await broken.read({ text, receivedOn: DEMO_DAY })).people.value).toBe(6)
    const right = modelReader({ complete: () => Promise.resolve({ ...good, vehicles: { ...good.vehicles, value: 2 } }) })
    expect((await right.read({ text, receivedOn: DEMO_DAY })).vehicles.value).toBe(2)
  })
})
