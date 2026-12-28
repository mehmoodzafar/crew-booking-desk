import { addDays, isDay, type Day } from './dates.ts'

/** The small part of iCalendar (RFC 5545) that booking portals use: whole-day events. */
export interface CalendarEvent {
  uid: string
  summary: string
  arrival: Day
  departure: Day
}

export interface CalendarFile {
  events: CalendarEvent[]
  skipped: { reason: string; uid: string }[]
}

export function parseCalendar(source: string): CalendarFile {
  if (!/BEGIN:VCALENDAR/i.test(source)) throw new Error('This is not an iCal file.')
  // Long lines are folded: a line that starts with a space continues the one before.
  const lines = source.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n')
  const events: CalendarEvent[] = []
  const skipped: CalendarFile['skipped'] = []
  let current: Record<string, string> | null = null
  let depth = 0
  for (const line of lines) {
    if (/^BEGIN:VEVENT/i.test(line)) current = {}
    else if (/^END:VEVENT/i.test(line)) {
      if (current) finish(current)
      current = null
    } else if (current && /^BEGIN:/i.test(line)) depth++ // an alarm inside the event has its own fields
    else if (current && /^END:/i.test(line)) depth--
    else if (current && depth === 0) {
      const at = line.indexOf(':')
      if (at > 0) current[(line.slice(0, at).split(';')[0] ?? '').toUpperCase()] = line.slice(at + 1).trim()
    }
  }
  return { events, skipped }

  function finish(field: Record<string, string>): void {
    const uid = field.UID ?? ''
    const start = toDay(field.DTSTART)
    const end = toDay(field.DTEND) ?? (start ? addDays(start, 1) : null)
    if (field.STATUS?.toUpperCase() === 'CANCELLED') return
    if (!uid) skipped.push({ uid: '(none)', reason: 'no UID' })
    else if (field.RRULE) skipped.push({ uid, reason: 'repeating events are not supported' })
    else if (!start || !end || end <= start) skipped.push({ uid, reason: 'no usable dates' })
    else if (events.some((e) => e.uid === uid)) skipped.push({ uid, reason: 'same UID twice in one file' })
    else events.push({ uid, summary: unescapeText(field.SUMMARY ?? 'Portal booking'), arrival: start, departure: end })
  }
}

function toDay(value: string | undefined): Day | null {
  const m = /^(\d{4})(\d\d)(\d\d)/.exec(value ?? '')
  const day = m ? `${m[1]}-${m[2]}-${m[3]}` : ''
  return isDay(day) ? day : null
}

const escapeText = (text: string) => text.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n')
const unescapeText = (text: string) => text.replace(/\\n/gi, ' ').replace(/\\([\\;,])/g, '$1')

/** Lines may be 75 bytes long at most. Counted in bytes, and never cut inside a character. */
function fold(line: string): string {
  const encoder = new TextEncoder()
  let out = ''
  let width = 0
  for (const char of line) {
    const size = encoder.encode(char).length
    if (width + size > 74) {
      out += '\r\n '
      width = 1
    }
    out += char
    width += size
  }
  return out
}

export function writeCalendar(name: string, events: CalendarEvent[], stamp: string): string {
  const compact = (day: Day) => day.replaceAll('-', '')
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Crew Booking Desk demo//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${escapeText(name)}`,
    ...events.flatMap((e) => [
      'BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${compact(e.arrival)}`, `DTEND;VALUE=DATE:${compact(e.departure)}`,
      `SUMMARY:${escapeText(e.summary)}`, 'TRANSP:OPAQUE', 'END:VEVENT',
    ]),
    'END:VCALENDAR',
  ]
  return `${lines.map(fold).join('\r\n')}\r\n`
}
