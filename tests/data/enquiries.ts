/**
 * 20 enquiries written after the rules were finished, to see how they do on text they were not made for.
 * Received on Monday, 4 January 2027. null means: a careful person would ask instead of guessing.
 * The result of the first run, before any fix, is in the README.
 */
export interface Expected {
  people: number | null
  arrival: string | null
  departure: string | null
  sites: string[] | null
  vehicles: number | null
  split: boolean | null
}
export const ENQUIRIES: [text: string, expected: Expected][] = [
  ['Guten Tag, für unser Projekt am Flughafen Leipzig/Halle suchen wir eine Unterkunft für 12 Mitarbeiter. Zeitraum: 15.02.2027 - 26.03.2027. Es werden 4 Firmenfahrzeuge mitgebracht. Mit freundlichen Grüßen',
    { people: 12, arrival: '2027-02-15', departure: '2027-03-26', sites: ['airport'], vehicles: 4, split: null }],
  ['Hi, do you have something for 3 guys near Schkeuditz? Arriving next Monday, leaving Friday the week after. One van. Cheers',
    { people: 3, arrival: '2027-01-11', departure: null, sites: ['schkeuditz'], vehicles: 1, split: null }],
  ['Sehr geehrte Damen und Herren, wir benötigen für unsere Schweißer (7 Personen) Zimmer in der Nähe von Leuna. Anreise Sonntag 17.01., Abreise Samstag 06.02. Bitte alles auf eine Rechnung. Fahrzeuge: 2',
    { people: 7, arrival: '2027-01-17', departure: '2027-02-06', sites: ['leuna'], vehicles: 2, split: false }],
  ['Hello, we need accommodation in Leipzig for a team of ten electricians, 1 March until 30 April 2027. We will have three cars and need a separate invoice for each project.',
    { people: 10, arrival: '2027-03-01', departure: '2027-04-30', sites: ['leipzig'], vehicles: 3, split: true }],
  ['Moin, brauche dringend was für 2 Leute ab morgen bis Freitag in Merseburg, kommen mit einem Bulli',
    { people: 2, arrival: '2027-01-05', departure: '2027-01-08', sites: ['merseburg'], vehicles: 1, split: null }],
  ['Hallo, haben Sie noch Kapazitäten für ca. 20 Mann im März? Baustelle ist in Bitterfeld. Genaues Datum folgt noch.',
    { people: null, arrival: null, departure: null, sites: ['bitterfeld'], vehicles: null, split: null }],
  ['Good morning, looking for beds for our scaffolding crew, 9 men, from 22.02.27 for six weeks. Job site: Böhlen power station. 2 vans and a trailer.',
    { people: 9, arrival: '2027-02-22', departure: '2027-04-05', sites: ['boehlen'], vehicles: 3, split: null }],
  ['Wir sind eine Firma aus Leipzig und suchen für 4 polnische Kollegen eine Wohnung in Halle, vom 1. Februar bis zum 31. März. Kein Parkplatz nötig.',
    { people: 4, arrival: '2027-02-01', departure: '2027-03-31', sites: ['halle'], vehicles: 0, split: null }],
  ['Hallo zusammen, 6 Monteure, davon arbeiten 4 in Halle und 2 in Merseburg. Start 08.02., Dauer 4 Wochen. Rechnungen bitte je Baustelle. 2 PKW.',
    { people: 6, arrival: '2027-02-08', departure: '2027-03-08', sites: ['halle', 'merseburg'], vehicles: 2, split: true }],
  ['Dear Sir or Madam, please send me an offer for 5 single beds in Leipzig North, check in 18/01/2027, check out 29/01/2027. No parking needed. PO 88412.',
    { people: 5, arrival: '2027-01-18', departure: '2027-01-29', sites: ['gvz'], vehicles: 0, split: null }],
  ['Guten Morgen, unser Trupp (5 Mann) braucht ab KW 6 für 3 Wochen eine Bleibe Nähe Star Park. Ein Transporter ist dabei.',
    { people: 5, arrival: '2027-02-08', departure: '2027-03-01', sites: ['halle-ost'], vehicles: 1, split: null }],
  ['Servus, zu viert in Weißenfels, 25.1. bis 12.2., zwei Autos. Geht das auch mit Hund?',
    { people: 4, arrival: '2027-01-25', departure: '2027-02-12', sites: ['weissenfels'], vehicles: 2, split: null }],
  ['We are a crew of 8 pipefitters working at the Leuna refinery. Can you host us from January 18th through February 12th? We drive two Sprinters. Please bill per cost centre.',
    { people: 8, arrival: '2027-01-18', departure: '2027-02-12', sites: ['chemiepark-leuna'], vehicles: 2, split: true }],
  ['Hallo, ich hätte gern ein Angebot: Zeitz, 01.03. - 28.05.2027, 3 Personen, 1 Fahrzeug, bitte mit Waschmaschine.',
    { people: 3, arrival: '2027-03-01', departure: '2027-05-28', sites: ['zeitz'], vehicles: 1, split: null }],
  ['Hello, next month we start in Delitzsch with seven or eight people for about ten weeks. What would it cost? Two vehicles.',
    { people: null, arrival: null, departure: null, sites: ['delitzsch'], vehicles: 2, split: null }],
  ['Betreff: Unterkunft Dachdecker. Einsatzort Markkleeberg, Personenanzahl 6, Anreise 11. Januar 2027, Aufenthalt 14 Nächte, Stellplätze 2.',
    { people: 6, arrival: '2027-01-11', departure: '2027-01-25', sites: ['markkleeberg'], vehicles: 2, split: null }],
  ['Wir suchen für zwei Trupps mit je 4 Mann Unterkünfte in Leipzig ab dem 18. Januar bis Ende Februar.',
    { people: 8, arrival: '2027-01-18', departure: null, sites: ['leipzig'], vehicles: null, split: null }],
  ['Hi there, 1 engineer, Halle, 12 to 23 April, coming by train.',
    { people: 1, arrival: '2027-04-12', departure: '2027-04-23', sites: ['halle'], vehicles: 0, split: null }],
  ['Guten Tag, unsere Firma sitzt in Dresden. Wir bauen in Gera eine Halle und suchen für 6 Leute ab 01.02. für 5 Wochen Betten.',
    { people: 6, arrival: '2027-02-01', departure: '2027-03-08', sites: null, vehicles: null, split: null }],
  ['Need rooms for 14 workers at the airport, Feb 1 to Feb 26, 2027, 5 vans, invoices split by site please (airport 9 people, Schkeuditz 5 people).',
    { people: 14, arrival: '2027-02-01', departure: '2027-02-26', sites: ['airport', 'schkeuditz'], vehicles: 5, split: true }],
]
