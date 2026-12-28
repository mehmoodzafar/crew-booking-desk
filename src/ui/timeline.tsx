import type { ReactNode } from 'react'
import { addDays, formatDay, formatShort, nightsBetween, weekday, type Day } from '../domain/dates.ts'

export interface Bar {
  key: string
  from: Day
  to: Day
  tone: number | 'other' | 'blocker'
  text: string
  title: string
}

/** Nights are columns. A bar covers the nights slept, so it ends where the next crew can start. */
export function Scale({ from, days }: { from: Day; days: number }) {
  const all = Array.from({ length: days }, (_, i) => addDays(from, i))
  const step = days > 50 ? 14 : 7
  return (
    <div className="scale" style={{ gridTemplateColumns: `repeat(${days}, minmax(0, 1fr))` }} aria-hidden="true">
      {all.map((d, i) =>
        weekday(d) === 0 && days - i >= 3 && Math.floor(i / 7) % (step / 7) === 0 ? <span key={d} style={{ gridColumn: `${i + 1} / span ${Math.min(step, days - i)}` }}>{formatShort(d, 'en').replace('Mon, ', '').replace('Mon ', '')}</span> : null,
      )}
    </div>
  )
}

export function Track({ from, days, bars, children }: { from: Day; days: number; bars: Bar[]; children?: ReactNode }) {
  const end = addDays(from, days)
  // Weekend columns are drawn as one repeating background, so a year of nights costs no elements.
  const offset = (7 - weekday(from)) % 7
  const cell = 100 / days
  const weekend = `repeating-linear-gradient(90deg, transparent 0 calc(var(--cell) * 5), var(--weekend) calc(var(--cell) * 5) calc(var(--cell) * 7))`
  return (
    <div className="track" style={{ gridTemplateColumns: `repeat(${days}, minmax(0, 1fr))`, containerType: 'inline-size' }}>
      <i className="weekend" style={{ ['--cell' as string]: `${cell}cqw`, backgroundImage: weekend, backgroundPosition: `calc(${offset} * ${cell}cqw) 0`, backgroundSize: `${cell * 7}cqw 100%` }} />
      {bars
        .filter((b) => b.from < end && b.to > from)
        .map((b) => {
          const start = Math.max(0, nightsBetween(from, b.from))
          const stop = Math.min(days, nightsBetween(from, b.to))
          return (
            <span key={b.key} className={`bar tone-${b.tone}`} style={{ gridColumn: `${start + 1} / ${stop + 1}` }} title={b.title}>
              {b.text && <span>{b.text}</span>}
            </span>
          )
        })}
      {children}
    </div>
  )
}

/** "11 Jan to 1 Feb 2027": the year is written once when it is the same. */
export const range = (from: Day, to: Day): string => `${from.slice(0, 4) === to.slice(0, 4) ? formatDay(from, 'en').slice(0, -5) : formatDay(from, 'en')} to ${formatDay(to, 'en')}`
