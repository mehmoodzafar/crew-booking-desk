import { useCallback, useEffect, useMemo, useState } from 'react'
import { formatShort } from '../domain/dates.ts'
import type { Db } from '../domain/db.ts'
import { getBoard, listEnquiries, type Enquiry } from '../domain/ops.ts'
import { readWithRules } from '../domain/rules-reader.ts'
import { DEMO_DAY, FLATS, SAMPLES, SEED_BOOKINGS, USERS, type Actor } from '../domain/seed.ts'
import type { Booking, Flat } from '../domain/types.ts'
import { CalendarView } from './calendar.tsx'
import { Desk, type DeskState } from './desk.tsx'
import { AuditView, CleaningView, InvoicesView, RulesView } from './lists.tsx'

export interface Board {
  flats: Flat[]
  bookings: Booking[]
  enquiries: Enquiry[]
}
export interface Session {
  db: Db | null
  actor: Actor
  board: Board
  refresh(): Promise<Board>
}

/** The first screen needs no database: the same functions run on the same sample data while Postgres starts. */
const FIRST_BOARD: Board = {
  flats: FLATS,
  bookings: SEED_BOOKINGS,
  enquiries: SAMPLES.map((s, i): Enquiry => {
    const reading = readWithRules({ text: s.text, receivedOn: DEMO_DAY })
    return { id: i + 1, receivedOn: DEMO_DAY, body: s.text, lang: reading.lang, reading, reader: 'rules', status: 'open' }
  }),
}

const TABS = ['Desk', 'Calendar', 'Cleaning', 'Invoices', 'Audit', 'Rules'] as const
export type Tab = (typeof TABS)[number]

export function App() {
  const [tab, setTab] = useState<Tab>('Desk')
  const [actor, setActor] = useState<Actor>(USERS[0] as Actor)
  const [db, setDb] = useState<Db | null>(null)
  const [failed, setFailed] = useState('')
  const [board, setBoard] = useState<Board>(FIRST_BOARD)
  const [enquiryId, setEnquiryId] = useState(1)
  const [desks, setDesks] = useState<Record<number, DeskState>>({})

  useEffect(() => {
    let live = true
    // Loaded after the first screen is drawn, because Postgres is the heavy part.
    void import('./browser-db.ts')
      .then((m) => m.openBrowserDb())
      .then((opened) => live && setDb(opened))
      .catch((error: unknown) => live && setFailed(error instanceof Error ? error.message : 'unknown error'))
    return () => {
      live = false
    }
  }, [])

  const refresh = useCallback(async () => {
    if (!db) return FIRST_BOARD
    const reader = USERS[0] as Actor
    const next = { ...(await getBoard(db, reader)), enquiries: await listEnquiries(db, reader) }
    setBoard(next)
    return next
  }, [db])

  const session = useMemo<Session>(() => ({ db, actor, board, refresh }), [db, actor, board, refresh])

  return (
    <>
      <header className="top">
        <div className="brand">
          <svg viewBox="0 0 26 22" width="26" height="22" aria-hidden="true">
            <rect x="0" y="0" width="17" height="6" rx="1.5" fill="#f0b429" />
            <rect x="5" y="8" width="21" height="6" rx="1.5" fill="#8fc1dd" />
            <rect x="0" y="16" width="12" height="6" rx="1.5" fill="#f0b429" />
          </svg>
          <h1>Crew Booking Desk</h1>
          <span className="company">Haldenblick Quartiere (invented)</span>
        </div>
        <nav aria-label="Main">
          {TABS.map((t) => (
            <button key={t} type="button" aria-current={t === tab ? 'page' : undefined} onClick={() => setTab(t)}>{t}</button>
          ))}
        </nav>
        <div className="who">
          <span className="day">Demo day {formatShort(DEMO_DAY, 'en')} 2027</span>
          <label>
            <span className="sr">Signed in as</span>
            <select value={actor.id} onChange={(e) => setActor(USERS.find((u) => u.id === e.target.value) ?? actor)}>
              {USERS.map((u) => <option key={u.id} value={u.id}>{u.name}, {u.role === 'desk' ? 'booking desk' : u.role === 'manager' ? 'office manager' : 'cleaning'}</option>)}
            </select>
          </label>
        </div>
      </header>
      <p className="notice">
        <span>Self-made demo with invented sample data. Enquiries are read by rules, not by an AI model.</span>
        <span role="status" className={failed ? 'bad' : ''}>
          {failed ? `The database did not start: ${failed}. Reload the page to try again.` : db ? 'Postgres is running in your browser. A reload resets it.' : 'Postgres is starting in your browser (about 5 MB).'}
        </span>
      </p>
      <main>
        {tab === 'Desk' && <Desk session={session} enquiryId={enquiryId} onEnquiry={setEnquiryId} desks={desks} onDesk={(id, state) => setDesks((d) => ({ ...d, [id]: state }))} onTab={setTab} />}
        {tab === 'Calendar' && <CalendarView session={session} />}
        {tab === 'Cleaning' && <CleaningView session={session} />}
        {tab === 'Invoices' && <InvoicesView session={session} onTab={setTab} />}
        {tab === 'Audit' && <AuditView session={session} />}
        {tab === 'Rules' && <RulesView />}
      </main>
    </>
  )
}
