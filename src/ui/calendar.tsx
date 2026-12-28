import { useState } from 'react'
import { nightsBetween } from '../domain/dates.ts'
import { exportCalendar, importCalendar, listPortalEvents, type ImportResult } from '../domain/ops.ts'
import { DEMO_DAY, SAMPLE_CALENDAR } from '../domain/seed.ts'
import type { Session } from './app.tsx'
import { message } from './desk.tsx'
import { useLoad, Waiting } from './lists.tsx'
import { range, Scale, Track } from './timeline.tsx'

const DAYS = 84

export function CalendarView({ session }: { session: Session }) {
  const { db, actor, board } = session
  const [flatId, setFlatId] = useState('F07')
  const [source, setSource] = useState('')
  const [result, setResult] = useState<ImportResult | null>(null)
  const [file, setFile] = useState('')
  const [problem, setProblem] = useState('')
  const events = useLoad(session, listPortalEvents)
  if (actor.role === 'cleaning') return <Waiting session={session} problem="Your role is not allowed to do this." />
  const flat = board.flats.find((f) => f.id === flatId)
  const run = async (work: () => Promise<void>) => {
    try {
      setProblem('')
      await work()
    } catch (error) {
      setProblem(message(error))
    }
  }
  const read = () => run(async () => {
    if (!db) return
    setResult(await importCalendar(db, actor, { flatId, source, today: DEMO_DAY }))
    await session.refresh()
    events.reload()
  })
  const write = () => run(async () => {
    if (!db) return
    const text = await exportCalendar(db, actor, flatId, '20270104T080000Z')
    setFile(text)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/calendar' }))
    link.download = `flat-${flatId}.ics`
    link.click()
    URL.revokeObjectURL(link.href)
  })
  const clashes = events.data?.filter((e) => e.state === 'clash') ?? []

  return (
    <section className="page calendar">
      <h2>All flats, 12 weeks</h2>
      <div className="fleet">
        <div className="row head"><span /><Scale from={DEMO_DAY} days={DAYS} /></div>
        {board.flats.map((f) => (
          <div className={`row${f.id === flatId ? ' picked' : ''}`} key={f.id}>
            <span>{f.name}<small>{f.beds} beds, {f.area}</small></span>
            <Track from={DEMO_DAY} days={DAYS} bars={board.bookings.filter((b) => b.flatId === f.id && b.departure > DEMO_DAY).map((b) => ({ key: b.id, from: b.arrival, to: b.departure, tone: b.source === 'portal' ? 5 : b.label.startsWith('Offer') ? 0 : 'other', text: nightsBetween(b.arrival, b.departure) > 9 ? b.label : '', title: `${b.label}, ${range(b.arrival, b.departure)}` }))} />
          </div>
        ))}
        <p className="legend"><i className="swatch tone-0" /> booked from an offer <i className="swatch tone-5" /> booking portal <i className="swatch tone-other" /> other bookings</p>
      </div>
      <div className="sync">
        <h3>Calendar sync</h3>
        <p>Read an iCal file from a booking portal into one flat. Reading the same file twice changes nothing, and a stay that overlaps is listed as a clash.</p>
        <label className="field"><span>Flat</span>
          <select value={flatId} onChange={(e) => { setFlatId(e.target.value); setResult(null); setFile('') }}>{board.flats.map((f) => <option key={f.id} value={f.id}>{f.name}, {f.area}</option>)}</select>
        </label>
        <label className="field"><span>iCal text</span>
          <textarea rows={7} value={source} onChange={(e) => setSource(e.target.value)} placeholder="BEGIN:VCALENDAR" spellCheck={false} />
        </label>
        <div className="buttons">
          <button type="button" className="quiet" onClick={() => setSource(SAMPLE_CALENDAR)}>Fill in the sample file</button>
          <label className="quiet file">Choose a file<input type="file" accept=".ics,text/calendar" onChange={(e) => void e.target.files?.[0]?.text().then(setSource)} /></label>
          <button type="button" className="primary" disabled={!db || !source.trim()} onClick={() => void read()}>{db ? `Read into ${flat?.name ?? ''}` : 'Database is starting'}</button>
          <button type="button" className="quiet" disabled={!db} onClick={() => void write()}>Export {flat?.name} as iCal</button>
        </div>
        <div aria-live="polite">
          {problem && <p className="box bad">{problem}</p>}
          {result && <p className="box good">{result.added} new, {result.moved} moved, {result.unchanged} unchanged, {result.removed} removed, {result.clashes.length} {result.clashes.length === 1 ? 'clash' : 'clashes'}{result.skipped.length > 0 && `, ${result.skipped.length} skipped (${result.skipped.map((s) => s.reason).join(', ')})`}.</p>}
        </div>
        {clashes.length > 0 && (
          <div className="box bad">
            <p><strong>Clashes to solve with the portal</strong></p>
            <ul>{clashes.map((c) => <li key={c.flatId + c.uid}>{board.flats.find((f) => f.id === c.flatId)?.name}: portal stay {range(c.arrival, c.departure)}{c.clash && <> overlaps {c.clash.label.toLowerCase()}, {range(c.clash.arrival, c.clash.departure)}</>}.</li>)}</ul>
          </div>
        )}
        {file && <><h3>Exported file</h3><p>Only the blocked nights, no names and no prices.</p><pre tabIndex={0}>{file}</pre></>}
      </div>
    </section>
  )
}

