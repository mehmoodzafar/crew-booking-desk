import { describe, expect, it } from 'vitest'
import { addDays, addMonths, isDay, isoWeekMonday, nextOccurrence, nightsBetween, nightsOf, overlaps, weekday } from '../../src/domain/dates.ts'
import { parseCalendar, writeCalendar } from '../../src/domain/ical.ts'
import { SAMPLE_CALENDAR } from '../../src/domain/seed.ts'

describe('dates', () => {
  it('knows which days exist', () => {
    expect(['2028-02-29', '2027-02-29', '2027-02-30', '2027-13-01', '27-01-01', ''].map(isDay)).toEqual([true, false, false, false, false, false])
  })
  it('counts nights, not days, also across the clock changes', () => {
    expect(nightsBetween('2027-01-11', '2027-02-01')).toBe(21)
    expect(nightsBetween('2027-03-27', '2027-03-29')).toBe(2)
    expect(nightsBetween('2027-10-30', '2027-11-01')).toBe(2)
    expect(nightsOf('2027-02-27', '2027-03-02')).toEqual(['2027-02-27', '2027-02-28', '2027-03-01'])
  })
  it('adds months without falling into the next one', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonths('2027-11-15', 3)).toBe('2028-02-15')
    expect(addMonths('2027-01-15', -1)).toBe('2026-12-15')
  })
  it('finds weekdays and ISO weeks', () => {
    expect(weekday('2027-01-04')).toBe(0)
    expect(weekday('2027-01-10')).toBe(6)
    expect(isoWeekMonday(2027, 1)).toBe('2027-01-04')
    expect(isoWeekMonday(2026, 1)).toBe('2025-12-29')
  })
  it('reads a date without a year as the next one', () => {
    expect(nextOccurrence('2027-01-04', 1, 3)).toBe('2028-01-03')
    expect(nextOccurrence('2027-01-04', 1, 4)).toBe('2027-01-04')
    expect(nextOccurrence('2027-01-04', 2, 30)).toBeNull()
  })
  it('lets a new crew arrive on the day the last one leaves', () => {
    expect(overlaps('2027-01-01', '2027-01-08', '2027-01-08', '2027-01-15')).toBe(false)
    expect(overlaps('2027-01-01', '2027-01-09', '2027-01-08', '2027-01-15')).toBe(true)
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })
})

const event = (lines: string) => `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\n${lines}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`

describe('iCal', () => {
  it('reads the sample file', () => {
    expect(parseCalendar(SAMPLE_CALENDAR).events.map((e) => [e.uid, e.arrival, e.departure])).toEqual([
      ['portal-7741@portal.example', '2027-02-02', '2027-02-09'],
      ['portal-7755@portal.example', '2027-03-01', '2027-03-08'],
      ['portal-7790@portal.example', '2027-01-10', '2027-01-14'],
    ])
  })
  it('joins folded lines and ignores fields of an alarm', () => {
    const { events } = parseCalendar(event('UID:a-very-long-\r\n uid@x\r\nBEGIN:VALARM\r\nUID:alarm\r\nEND:VALARM\r\nDTSTART;VALUE=DATE:20270201\r\nDTEND;VALUE=DATE:20270205\r\nSUMMARY:One\\, two'))
    expect(events).toEqual([{ uid: 'a-very-long-uid@x', summary: 'One, two', arrival: '2027-02-01', departure: '2027-02-05' }])
  })
  it('takes one night when there is no end, and says what it skipped', () => {
    expect(parseCalendar(event('UID:1\r\nDTSTART:20270201T150000Z')).events[0]?.departure).toBe('2027-02-02')
    expect(parseCalendar(event('UID:2\r\nDTSTART;VALUE=DATE:20270201\r\nRRULE:FREQ=WEEKLY')).skipped[0]?.reason).toContain('repeating')
    expect(parseCalendar(event('DTSTART;VALUE=DATE:20270201')).skipped[0]?.reason).toBe('no UID')
    expect(parseCalendar(event('UID:3\r\nDTSTART;VALUE=DATE:20270231')).skipped[0]?.reason).toBe('no usable dates')
    expect(parseCalendar(event('UID:4\r\nSTATUS:CANCELLED\r\nDTSTART;VALUE=DATE:20270201')).events).toEqual([])
    expect(() => parseCalendar('hello')).toThrow()
  })
  it('writes files that it can read back, with short lines', () => {
    const events = [{ uid: 'u1@x', summary: `Größe, ${'sehr '.repeat(30)}lang; Ende`, arrival: '2027-02-01', departure: '2027-02-05' }]
    const text = writeCalendar('Flat Zaunkönig', events, '20270104T080000Z')
    expect(text.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true)
    expect(parseCalendar(text).events).toEqual(events)
  })
})
