import type { Tx } from './db.ts'
import type { Booking, Flat } from './types.ts'

/** All sample data is invented: company, people, flats, prices and stays. The demo day is fixed so results never change. */
export const DEMO_DAY = '2027-01-04'

export type Role = 'manager' | 'desk' | 'cleaning'
export interface Actor {
  id: string
  name: string
  role: Role
}
export const USERS: Actor[] = [
  { id: 'jana', name: 'Jana Wirth', role: 'desk' },
  { id: 'ole', name: 'Ole Brandt', role: 'manager' },
  { id: 'milena', name: 'Milena Sommer', role: 'cleaning' },
]

type Row = [id: string, name: string, area: string, city: string, lat: number, lng: number, beds: number, parking: number, night: number, cleaning: number]
const ROWS: Row[] = [
  ['F01', 'Amsel', 'Leuna Nord', 'Leuna', 51.329, 12.012, 5, 2, 105, 75],
  ['F02', 'Bachstelze', 'Leuna Süd', 'Leuna', 51.312, 12.018, 4, 1, 92, 65],
  ['F03', 'Buchfink', 'Leuna Mitte', 'Leuna', 51.32, 12.01, 2, 1, 52, 45],
  ['F04', 'Dohle', 'Merseburg Süd', 'Merseburg', 51.345, 11.995, 3, 1, 69, 55],
  ['F05', 'Eisvogel', 'Merseburg Altstadt', 'Merseburg', 51.359, 11.998, 4, 0, 84, 65],
  ['F06', 'Elster', 'Merseburg West', 'Merseburg', 51.357, 11.975, 6, 2, 126, 85],
  ['F07', 'Falke', 'Merseburg Nord', 'Merseburg', 51.372, 11.985, 3, 2, 72, 55],
  ['F08', 'Grünfink', 'Schkopau', 'Schkopau', 51.392, 11.98, 4, 2, 88, 65],
  ['F09', 'Habicht', 'Halle Süd', 'Halle', 51.45, 11.97, 4, 1, 90, 65],
  ['F10', 'Kiebitz', 'Halle Süd', 'Halle', 51.452, 11.975, 3, 1, 68, 55],
  ['F11', 'Kleiber', 'Halle Mitte', 'Halle', 51.482, 11.97, 2, 0, 50, 45],
  ['F12', 'Kranich', 'Halle Ost', 'Halle', 51.478, 12.01, 6, 3, 132, 85],
  ['F13', 'Lerche', 'Halle Ost', 'Halle', 51.474, 12.015, 4, 1, 88, 65],
  ['F14', 'Meise', 'Halle Neustadt', 'Halle', 51.479, 11.92, 3, 1, 63, 55],
  ['F15', 'Milan', 'Halle Neustadt', 'Halle', 51.481, 11.915, 5, 1, 102, 75],
  ['F16', 'Pirol', 'Halle Nord', 'Halle', 51.505, 11.96, 2, 1, 48, 45],
  ['F17', 'Rabe', 'Schkeuditz Mitte', 'Schkeuditz', 51.396, 12.222, 4, 2, 94, 65],
  ['F18', 'Reiher', 'Schkeuditz West', 'Schkeuditz', 51.398, 12.2, 3, 1, 70, 55],
  ['F19', 'Rotkehlchen', 'Schkeuditz Ost', 'Schkeuditz', 51.394, 12.245, 5, 2, 115, 75],
  ['F20', 'Schwalbe', 'Leipzig Wahren', 'Leipzig', 51.38, 12.318, 4, 1, 98, 65],
  ['F21', 'Specht', 'Leipzig Wahren', 'Leipzig', 51.382, 12.322, 3, 1, 75, 55],
  ['F22', 'Sperling', 'Leipzig Gohlis', 'Leipzig', 51.362, 12.37, 4, 0, 96, 65],
  ['F23', 'Star', 'Leipzig Eutritzsch', 'Leipzig', 51.37, 12.385, 6, 2, 144, 85],
  ['F24', 'Stieglitz', 'Leipzig Mockau', 'Leipzig', 51.378, 12.41, 3, 1, 72, 55],
  ['F25', 'Storch', 'Leipzig Plagwitz', 'Leipzig', 51.33, 12.335, 2, 0, 56, 45],
  ['F26', 'Uhu', 'Leipzig Grünau', 'Leipzig', 51.318, 12.28, 5, 2, 108, 75],
  ['F27', 'Wachtel', 'Leipzig Connewitz', 'Leipzig', 51.305, 12.375, 3, 0, 74, 55],
  ['F28', 'Zaunkönig', 'Leipzig Paunsdorf', 'Leipzig', 51.35, 12.455, 4, 2, 92, 65],
  ['F29', 'Zeisig', 'Leipzig Stötteritz', 'Leipzig', 51.32, 12.425, 2, 1, 52, 45],
  ['F30', 'Mauersegler', 'Leipzig Thekla', 'Leipzig', 51.375, 12.43, 5, 2, 116, 75],
]
export const FLATS: Flat[] = ROWS.map(([id, name, area, city, lat, lng, beds, parking, night, cleaning]) => ({
  id, name, area, city, lat, lng, beds, parking,
  nightCents: night * 100,
  // The long stay price is about 15 percent lower and always a whole euro.
  longNightCents: Math.round(night * 0.85) * 100,
  cleaningCents: cleaning * 100,
}))

type Stay = [flat: string, label: string, source: 'desk' | 'portal', people: number, arrival: string, departure: string]
const STAYS: Stay[] = [
  ['F02', 'Pipe crew, 4 people', 'desk', 4, '2026-12-28', '2027-01-16'],
  ['F06', 'Scaffold crew, 6 people', 'desk', 6, '2027-01-04', '2027-01-30'],
  ['F01', 'Insulation crew, 5 people', 'desk', 5, '2027-02-08', '2027-02-27'],
  ['F04', 'Portal guest', 'portal', 2, '2027-01-04', '2027-01-09'],
  ['F05', 'Welding crew, 3 people', 'desk', 3, '2027-01-18', '2027-02-06'],
  ['F07', 'Portal guest', 'portal', 3, '2027-02-04', '2027-02-14'],
  ['F08', 'Crane crew, 4 people', 'desk', 4, '2027-01-25', '2027-02-20'],
  ['F09', 'Road crew, 4 people', 'desk', 4, '2027-01-11', '2027-02-05'],
  ['F10', 'Portal guest', 'portal', 2, '2027-01-14', '2027-01-20'],
  ['F12', 'Hall steel crew, 6 people', 'desk', 6, '2027-01-04', '2027-02-13'],
  ['F13', 'Portal guest', 'portal', 4, '2027-01-08', '2027-01-15'],
  ['F15', 'Dry lining crew, 5 people', 'desk', 5, '2027-02-15', '2027-03-20'],
  ['F17', 'Baggage hall crew, 4 people', 'desk', 4, '2027-01-04', '2027-02-26'],
  ['F18', 'Cable crew, 3 people', 'desk', 3, '2027-02-10', '2027-03-05'],
  ['F19', 'Apron crew, 5 people', 'desk', 5, '2027-02-01', '2027-02-24'],
  ['F20', 'Portal guest', 'portal', 4, '2027-01-10', '2027-01-17'],
  ['F21', 'Portal guest', 'portal', 2, '2027-02-22', '2027-03-02'],
  ['F23', 'Electrical crew, 6 people', 'desk', 6, '2027-01-11', '2027-03-06'],
  ['F24', 'Portal guest', 'portal', 3, '2027-01-19', '2027-01-26'],
  ['F26', 'Facade crew, 5 people', 'desk', 5, '2027-01-04', '2027-01-29'],
  ['F28', 'Window crew, 4 people', 'desk', 4, '2027-01-18', '2027-02-13'],
  ['F30', 'Rail crew, 4 people', 'desk', 4, '2027-01-04', '2027-02-10'],
]
export const SEED_BOOKINGS: Booking[] = STAYS.map(([flatId, label, source, people, arrival, departure], i) => ({ id: String(i + 1), flatId, label, source, people, arrival, departure }))

export const SAMPLES: { title: string; text: string }[] = [
  {
    title: 'Leuna, two sites, split invoice',
    text: 'Hallo,\n\nwir brauchen ab Montag für 3 Wochen Unterkunft für 8 Monteure nahe Chemiepark Leuna, 2 Transporter. 5 Mann arbeiten in Leuna, 3 in Schkopau.\n\nRechnung bitte getrennt nach Baustelle.\n\nViele Grüße\nBauleitung',
  },
  {
    title: 'Leipzig, stay across 1 March',
    text: 'Hello,\n\nwe are looking for accommodation for 6 technicians from 15 February to 12 March 2027. The site is in the freight village Leipzig North and we come with one van.\n\nOne invoice is fine, please print PO 45-2207 on it.\n\nKind regards\nSite office',
  },
  {
    title: 'Halle, details unclear',
    text: 'Guten Tag,\n\nhaben Sie Anfang Februar noch etwas in Halle frei? Wir sind 5 oder 6 Leute und bleiben ungefähr zwei Wochen. Parken müssten wir auch.\n\nDanke und Gruß',
  },
]

/** An iCal file as a booking portal would send it: new stays and one that clashes when it is read into flat Falke. */
export const SAMPLE_CALENDAR = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Sample portal//EN
BEGIN:VEVENT
UID:portal-7741@portal.example
DTSTART;VALUE=DATE:20270202
DTEND;VALUE=DATE:20270209
SUMMARY:Reserved
END:VEVENT
BEGIN:VEVENT
UID:portal-7755@portal.example
DTSTART;VALUE=DATE:20270301
DTEND;VALUE=DATE:20270308
SUMMARY:Reserved
END:VEVENT
BEGIN:VEVENT
UID:portal-7790@portal.example
DTSTART;VALUE=DATE:20270110
DTEND;VALUE=DATE:20270114
SUMMARY:Reserved
END:VEVENT
END:VCALENDAR
`

export async function seed(tx: Tx): Promise<void> {
  await tx.query('insert into users (id, name, role) select id, name, role from jsonb_to_recordset($1::jsonb) as u(id text, name text, role text)', [JSON.stringify(USERS)])
  await tx.query(
    `insert into flats (id, name, area, city, lat, lng, beds, parking, night_cents, long_night_cents, cleaning_cents)
     select id, name, area, city, lat, lng, beds, parking, "nightCents", "longNightCents", "cleaningCents"
     from jsonb_to_recordset($1::jsonb) as f(id text, name text, area text, city text, lat float8, lng float8, beds int, parking int, "nightCents" int, "longNightCents" int, "cleaningCents" int)`,
    [JSON.stringify(FLATS)],
  )
  await tx.query('insert into beds (flat_id, bed) select id, generate_series(1, beds) from flats')
  await tx.query(
    `insert into bookings (flat_id, source, label, people, stay)
     select "flatId", source, label, people, daterange(arrival, departure)
     from jsonb_to_recordset($1::jsonb) as b(id text, "flatId" text, source text, label text, people int, arrival date, departure date) order by id::int`,
    [JSON.stringify(SEED_BOOKINGS)],
  )
  await tx.query('insert into cleaning_tasks (booking_id, flat_id, due_on) select id, flat_id, upper(stay) from bookings')
}
