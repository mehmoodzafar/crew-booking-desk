import { useMemo, useState, type ReactNode } from 'react'
import { planStay } from '../domain/allocate.ts'
import { addDays, formatMonth, nightsBetween, type Lang } from '../domain/dates.ts'
import { questionsLetter, questionText } from '../domain/letters.ts'
import { formatCents, formatRate } from '../domain/money.ts'
import { addEnquiry, approveOffer, bookDirect, buildDraft, draftOffer, type Approval, type Enquiry, type Offer } from '../domain/ops.ts'
import type { FactState, Reading, Span } from '../domain/reader.ts'
import { PLACES } from '../domain/places.ts'
import type { Quote } from '../domain/pricing.ts'
import { rulesReader } from '../domain/rules-reader.ts'
import { DEMO_DAY, SAMPLES, USERS, type Actor } from '../domain/seed.ts'
import { SETTINGS } from '../domain/settings.ts'
import type { Flat, Plan, PlanResult, Refusal, StayRequest } from '../domain/types.ts'
import type { Session, Tab } from './app.tsx'
import { formFrom, requestFrom, type Form } from './form.ts'
import { range, Scale, Track, type Bar } from './timeline.tsx'

export interface DeskState {
  form: Form
  option: number
  lang: Lang
  letter: string | null
  outcome: Approval | null
  colleague: string
  problem: string
}
const freshDesk = (e: Enquiry): DeskState => ({ form: formFrom(e.reading), option: 0, lang: e.lang, letter: null, outcome: null, colleague: '', problem: '' })

const money = (cents: number) => formatCents(cents, 'en')
const nameOf = (flats: Flat[], id: string) => flats.find((f) => f.id === id)?.name ?? id
const listNames = (names: string[]) => new Intl.ListFormat('en-GB').format(names)
export const message = (error: unknown): string => (error instanceof Error && error.name === 'AppError' ? error.message : 'Something went wrong. Nothing was saved.')

export function Desk({ session, enquiryId, onEnquiry, desks, onDesk, onTab }: {
  session: Session
  enquiryId: number
  onEnquiry(id: number): void
  desks: Record<number, DeskState>
  onDesk(id: number, state: DeskState): void
  onTab(tab: Tab): void
}) {
  const { board, actor, db } = session
  const enquiry = board.enquiries.find((e) => e.id === enquiryId) ?? board.enquiries[0]
  const [busy, setBusy] = useState(false)
  if (actor.role === 'cleaning') return <p className="empty">{actor.name} works in cleaning and sees the cleaning list only. Enquiries, customers and prices stay with the office. Switch the user at the top right to continue.</p>
  if (!enquiry) return null

  const state = desks[enquiry.id] ?? freshDesk(enquiry)
  const update = (part: Partial<DeskState>) => onDesk(enquiry.id, { ...state, ...part })
  const edit = (form: Form) => onDesk(enquiry.id, { ...state, form, option: 0, letter: null, outcome: null, colleague: '', problem: '' })
  const booked = state.outcome?.ok ? state.outcome.offer : null

  return (
    <div className="desk">
      <section className="col intake" aria-label="Enquiry">
        <EnquiryPicker session={session} current={enquiry.id} onPick={onEnquiry} />
        <article className="mail">
          <Highlighted text={enquiry.body} reading={enquiry.reading} />
        </article>
        <Open reading={enquiry.reading} hidden={booked !== null} />
        <Facts form={state.form} reading={enquiry.reading} locked={booked !== null} onChange={edit} />
      </section>
      <Work
        key={enquiry.id}
        session={session} enquiry={enquiry} state={state} booked={booked} busy={busy} onTab={onTab} update={update}
        approve={async (request, flatIds, letter) => {
          if (!db) return
          setBusy(true)
          try {
            const draft = await draftOffer(db, actor, { enquiryId: enquiry.id, request, flatIds, lang: state.lang, today: DEMO_DAY, letter })
            const outcome = await approveOffer(db, actor, draft.id)
            await session.refresh()
            update({ outcome, problem: '', colleague: '', option: 0, letter: outcome.ok ? state.letter : null })
          } catch (error) {
            update({ problem: message(error) })
          } finally {
            setBusy(false)
          }
        }}
        colleague={async (flat, request) => {
          if (!db) return
          setBusy(true)
          const other = USERS.find((u) => u.id !== actor.id && u.role !== 'cleaning') as Actor
          const arrival = addDays(request.departure, -2)
          try {
            // The board is not refreshed on purpose: this screen is now out of date, as in a real office.
            await bookDirect(db, other, { flatId: flat.id, label: 'Phone booking', people: Math.min(2, flat.beds), arrival, departure: addDays(arrival, 6) })
            update({ colleague: `${other.name} just booked ${flat.name} from ${range(arrival, addDays(arrival, 6))} on the phone. Your screen does not know it yet. Press Approve.`, problem: '' })
          } catch (error) {
            update({ problem: message(error) })
          } finally {
            setBusy(false)
          }
        }}
      />
    </div>
  )
}

function EnquiryPicker({ session, current, onPick }: { session: Session; current: number; onPick(id: number): void }) {
  const [writing, setWriting] = useState(false)
  const [text, setText] = useState('')
  const [problem, setProblem] = useState('')
  const { db, actor, board } = session
  const title = (e: Enquiry) => SAMPLES[e.id - 1]?.title ?? `${e.body.replace(/\s+/g, ' ').slice(0, 40)}...`

  const read = async () => {
    if (!db) return
    try {
      const added = await addEnquiry(db, actor, rulesReader, { text, receivedOn: DEMO_DAY })
      await session.refresh()
      setText('')
      setWriting(false)
      setProblem('')
      onPick(added.id)
    } catch (error) {
      setProblem(message(error))
    }
  }

  return (
    <div className="picker">
      <h2>Enquiries</h2>
      <ul>
        {board.enquiries.map((e) => (
          <li key={e.id}>
            <button type="button" aria-pressed={e.id === current && !writing} onClick={() => { setWriting(false); onPick(e.id) }}>
              <span>{title(e)}</span>
              <em className={e.status}>{e.status === 'booked' ? 'booked' : e.reading.questions.some((q) => q.blocking) ? 'needs answers' : 'ready'}</em>
            </button>
          </li>
        ))}
        <li><button type="button" aria-expanded={writing} onClick={() => setWriting(!writing)}><span>Paste your own enquiry</span><em>German or English</em></button></li>
      </ul>
      {writing && (
        <form onSubmit={(e) => { e.preventDefault(); void read() }}>
          <label htmlFor="own">Enquiry text</label>
          <textarea id="own" rows={6} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} placeholder="We need beds for 5 workers near Schkeuditz from 8 February for 2 weeks, one van." />
          {problem && <p className="error" role="alert">{problem}</p>}
          <button className="primary" type="submit" disabled={!db || text.trim() === ''}>{db ? 'Read enquiry' : 'Database is starting'}</button>
        </form>
      )}
    </div>
  )
}

/** Marks the exact words each value was read from. */
function Highlighted({ text, reading }: { text: string; reading: Reading }) {
  const facts: [string, FactState, Span[]][] = [
    ['People', reading.people.state, reading.people.spans], ['Arrival', reading.arrival.state, reading.arrival.spans], ['Departure', reading.departure.state, reading.departure.spans],
    ['Work site', reading.sites.state, reading.sites.spans], ['Vehicles', reading.vehicles.state, reading.vehicles.spans], ['Invoice', reading.splitInvoices.state, reading.splitInvoices.spans],
    ['Reference', reading.reference.state, reading.reference.spans],
  ]
  const marks = facts.flatMap(([name, state, spans]) => spans.map(([start, end]) => ({ name, state, start, end }))).sort((a, b) => a.start - b.start || b.end - a.end)
  const parts: ReactNode[] = []
  let at = 0
  for (const m of marks) {
    if (m.start < at) continue
    parts.push(text.slice(at, m.start), <mark key={m.start} className={m.state} title={`${m.name}: ${LABEL[m.state]}`}>{text.slice(m.start, m.end)}</mark>)
    at = m.end
  }
  parts.push(text.slice(at))
  return <p>{parts}</p>
}

/** Not needed for a price, but the customer should answer it. These go into the letter as well. */
function Open({ reading, hidden }: { reading: Reading; hidden: boolean }) {
  const open = reading.questions.filter((q) => !q.blocking)
  if (hidden || open.length === 0) return null
  return (
    <div className="open">
      <h3>Still to confirm</h3>
      <ul>{open.map((q) => <li key={q.code}>{questionText(q, 'en')}</li>)}</ul>
    </div>
  )
}

const LABEL: Record<FactState, string> = { stated: 'in the text', worked_out: 'worked out', unclear: 'unclear', missing: 'not mentioned' }

function Facts({ form, reading, locked, onChange }: { form: Form; reading: Reading; locked: boolean; onChange(form: Form): void }) {
  const first = formFrom(reading)
  const tag = (state: FactState, changed: boolean) => <em className={`tag ${changed ? 'changed' : state}`}>{changed ? 'set by you' : LABEL[state]}</em>
  const field = (key: 'people' | 'arrival' | 'departure' | 'vehicles', label: string, type: 'number' | 'date') => (
    <label className="field">
      <span>{label}{tag(reading[key].state, form[key] !== first[key])}</span>
      <input type={type} name={key} value={form[key]} min={type === 'number' ? 0 : DEMO_DAY} max={type === 'number' ? SETTINGS.maximumPeople : undefined} onChange={(e) => onChange({ ...form, [key]: e.target.value })} />
    </label>
  )
  const centre = (i: number, part: Partial<Form['centres'][number]>) => onChange({ ...form, centres: form.centres.map((c, n) => (n === i ? { ...c, ...part } : c)) })
  return (
    <fieldset className="facts" disabled={locked}>
      <legend>What we read, and you can correct</legend>
      <div className="pair">{field('people', 'People', 'number')}{field('vehicles', 'Vehicles', 'number')}</div>
      <div className="pair">{field('arrival', 'Arrival', 'date')}{field('departure', 'Departure', 'date')}</div>
      <div className="sites">
        <span className="caption">Work sites{tag(reading.sites.state, JSON.stringify(form.centres) !== JSON.stringify(first.centres))}</span>
        {form.centres.map((c, i) => (
          <div className={form.centres.length === 1 ? 'site single' : 'site'} key={i}>
            <i className={`swatch tone-${i}`} aria-hidden="true" />
            <select aria-label={`Work site ${i + 1}`} value={c.place} onChange={(e) => centre(i, { place: e.target.value, label: PLACES.find((p) => p.key === e.target.value)?.name ?? '' })}>
              <option value="">Choose a place</option>
              {PLACES.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
            </select>
            {form.centres.length > 1 && <input aria-label={`People at site ${i + 1}`} type="number" min={1} value={c.people} onChange={(e) => centre(i, { people: e.target.value })} />}
            {form.centres.length > 1 && <button type="button" className="quiet" aria-label={`Remove site ${i + 1}`} onClick={() => onChange({ ...form, centres: form.centres.filter((_, n) => n !== i) })}>Remove</button>}
          </div>
        ))}
        {form.centres.length < 6 && <button type="button" className="quiet" onClick={() => onChange({ ...form, centres: [...form.centres.map((c) => (form.centres.length === 1 ? { ...c, people: form.people } : c)), { label: '', place: '', people: '' }] })}>Add a site</button>}
      </div>
      <label className="check">
        <input type="checkbox" checked={form.splitInvoices} onChange={(e) => onChange({ ...form, splitInvoices: e.target.checked })} />
        Separate invoice per site {tag(reading.splitInvoices.state, form.splitInvoices !== first.splitInvoices)}
      </label>
      {reading.reference.value && <p className="ref">Order number {reading.reference.value} {tag(reading.reference.state, false)}</p>}
    </fieldset>
  )
}

function Work({ session, enquiry, state, booked, busy, update, approve, colleague, onTab }: {
  session: Session
  enquiry: Enquiry
  state: DeskState
  booked: Offer | null
  busy: boolean
  update(part: Partial<DeskState>): void
  approve(request: StayRequest, flatIds: string[], letter: string | undefined): Promise<void>
  colleague(flat: Flat, request: StayRequest): Promise<void>
  onTab(tab: Tab): void
}) {
  const { board, db } = session
  const { flats, bookings } = board
  const { lang } = state
  const checked = useMemo(() => requestFrom(state.form), [state.form])
  const result = useMemo<PlanResult | null>(() => (checked.request ? planStay(checked.request, flats, bookings) : null), [checked, flats, bookings])
  const open = enquiry.reading.questions.filter((q) => !q.blocking || !checked.request)

  if (!checked.request || !result) {
    const blocking = open.filter((q) => q.blocking)
    return (
      <>
        <section className="col plan" aria-label="Bed plan">
          <h2 className="finding">{blocking.length > 0 ? 'No plan yet. The enquiry leaves something open.' : 'This stay cannot be planned yet.'}</h2>
          <p>Nothing is guessed here. Send the questions, or fill in the fields on the left when you know the answers. The plan and the price appear as soon as they are complete.</p>
          <ul className="problems">{checked.problems?.map((p) => <li key={p}>{p}</li>)}</ul>
          {open.length > 0 && (
            <>
              <h3>What to ask the customer</h3>
              <ul className="asks">{open.map((q) => <li key={q.code}>{questionText(q, 'en')}{q.blocking && <em className="tag unclear">needed for the offer</em>}</li>)}</ul>
            </>
          )}
        </section>
        <section className="col price" id="price" aria-label="Reply">
          <Letter lang={lang} title="Reply with questions" text={questionsLetter(lang, open)} locked={false} onLang={(l) => update({ lang: l, letter: null })} onText={null} />
        </section>
      </>
    )
  }

  const request = checked.request
  const options = result.plan ? [result.plan, ...result.alternatives] : []
  const plan = booked?.plan ?? options[state.option] ?? null
  if (!plan) {
    return (
      <section className="col plan wide" aria-label="Bed plan">
        <h2 className="finding">Not enough free beds for {request.people} people on all {nightsBetween(request.arrival, request.departure)} nights.</h2>
        <p>The search went {result.ringKm} km around the site. Try other dates, or split the group into two enquiries.</p>
        <Others result={result} flats={flats} />
      </section>
    )
  }

  const flatIds = plan.uses.map((u) => u.flatId)
  const draft = buildDraft({ request, flats, flatIds, lang, today: DEMO_DAY, questions: enquiry.reading.questions.filter((q) => !q.blocking), reference: enquiry.reading.reference.value })
  const quote = booked?.quote ?? draft.quote
  const refusal = state.outcome && !state.outcome.ok ? state.outcome : null
  const last = plan.uses.at(-1)
  const lastFlat = flats.find((f) => f.id === last?.flatId)

  return (
    <>
      <section className="col plan" aria-label="Bed plan">
        <h2 className="finding">
          {request.people} single beds in {plan.uses.length === 1 ? 'one flat' : `${plan.uses.length} flats`}, free for all {quote.nights} nights
        </h2>
        <p className="sub">
          {range(request.arrival, request.departure)}. {plan.emptyBeds === 0 ? 'No empty beds.' : `${plan.emptyBeds} ${plan.emptyBeds === 1 ? 'bed stays' : 'beds stay'} empty.`}{' '}
          {request.vehicles === 0 ? 'No parking needed.' : plan.vehiclesWithoutSpace === 0 ? `Parking for ${request.vehicles === 1 ? 'the vehicle' : `all ${request.vehicles} vehicles`}.` : <strong>{plan.vehiclesWithoutSpace} of {request.vehicles} vehicles without a space.</strong>}
        </p>
        {!booked && options.length > 1 && (
          <fieldset className="options">
            <legend className="sr">Options</legend>
            {options.map((o, i) => (
              <label key={o.uses.map((u) => u.flatId).join()}>
                <input type="radio" name="option" checked={i === state.option} onChange={() => update({ option: i, letter: null })} />
                <span><b>{i === 0 ? 'Best' : `Option ${i + 1}`}</b> {o.uses.map((u) => nameOf(flats, u.flatId)).join(' + ')}</span>
              </label>
            ))}
          </fieldset>
        )}
        <StayBoard plan={plan} request={request} session={session} />
        {!booked && <Others result={result} flats={flats} />}
      </section>

      <section className="col price" id="price" aria-label="Price and approval">
        <Price quote={quote} flats={flats} />
        <Outcome state={state} booked={booked} flats={flats} onTab={onTab} onNext={() => update({ outcome: null })} hasNext={refusal?.next.plan != null} />
        {!booked && !refusal && (
          <div className="approve">
            <button type="button" className="primary" disabled={!db || busy} onClick={() => void approve(request, flatIds, state.letter ?? undefined)}>
              {db ? `Approve and book ${flatIds.length === 1 ? '1 flat' : `${flatIds.length} flats`}` : 'Database is starting'}
            </button>
            {!state.colleague && lastFlat && (
              <button type="button" className="quiet" disabled={!db || busy} onClick={() => void colleague(lastFlat, request)}>
                Test a clash: let a colleague book {lastFlat.name} first
              </button>
            )}
          </div>
        )}
        <Letter lang={booked?.lang ?? lang} title={booked ? 'Approved offer' : 'Offer draft'} text={booked?.letter ?? state.letter ?? draft.letter} locked={booked !== null} onLang={(l) => update({ lang: l, letter: null })} onText={(letter) => update({ letter })} />
        <h3>{booked ? 'Invoices' : 'Invoice preview'}</h3>
        <table className="lines">
          <tbody>
            {draft.invoices.map((i) => (
              <tr key={i.month + i.costCentre}>
                <th scope="row">{formatMonth(i.month, 'en')}<small>{request.splitInvoices ? i.costCentre : 'one invoice'}, {i.bedNights} bed nights</small></th>
                <td>{money(i.totalCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <a className="jump" href="#price"><span>{request.people} beds, {plan.uses.length === 1 ? '1 flat' : `${plan.uses.length} flats`}</span><b>{money(quote.totalCents)}</b><span>Price and approval</span></a>
    </>
  )
}

function Outcome({ state, booked, flats, onNext, onTab, hasNext }: { state: DeskState; booked: Offer | null; flats: Flat[]; onNext(): void; onTab(tab: Tab): void; hasNext: boolean }) {
  const { outcome } = state
  return (
    <div aria-live="polite">
      {state.problem && <p className="box bad">{state.problem}</p>}
      {state.colleague && <p className="box warn">{state.colleague}</p>}
      {booked && (
        <div className="box good">
          <p><strong>Booked by {booked.approvedBy}.</strong> {listNames(booked.plan.uses.map((u) => nameOf(flats, u.flatId)))} went in together, in one transaction. Cleaning is planned for the departure day.</p>
          <p className="links">
            <button type="button" className="quiet" onClick={() => onTab('Calendar')}>Calendar</button>
            <button type="button" className="quiet" onClick={() => onTab('Cleaning')}>Cleaning</button>
            <button type="button" className="quiet" onClick={() => onTab('Invoices')}>Invoices</button>
          </p>
        </div>
      )}
      {outcome && !outcome.ok && (
        <div className="box bad">
          <p><strong>Not booked. The database refused the overlap,</strong> so none of the flats were taken.</p>
          <ul>{outcome.blockedBy.map((b) => <li key={b.id}>{nameOf(flats, b.flatId)}: {b.label}, {range(b.arrival, b.departure)}</li>)}</ul>
          {hasNext ? (
            <>
              <p>The next best option is on the plan now: {listNames(outcome.next.plan?.uses.map((u) => nameOf(flats, u.flatId)) ?? [])}.</p>
              <button type="button" className="primary" onClick={onNext}>Use this option</button>
            </>
          ) : <p>No other flats are free for the whole stay.</p>}
        </div>
      )}
    </div>
  )
}

function StayBoard({ plan, request, session }: { plan: Plan; request: StayRequest; session: Session }) {
  const { flats, bookings } = session.board
  const from = addDays(request.arrival, -4)
  const days = nightsBetween(from, request.departure) + 6
  return (
    <div className="stay">
      <div className="row head"><span /><Scale from={from} days={days} /></div>
      {plan.uses.map((use, index) => {
        const flat = flats.find((f) => f.id === use.flatId)
        if (!flat) return null
        const before = plan.uses.slice(0, index).reduce((sum, u) => sum + u.beds.length, 0)
        const others = bookings.filter((b) => b.flatId === flat.id && !(b.arrival === request.arrival && b.departure === request.departure))
        return (
          <div className="flat" key={flat.id}>
            <h3>
              {flat.name} <span>{flat.area}</span>
              <small>{use.km} km to site, {flat.parking === 0 ? 'no parking' : `${use.parkedVehicles} of ${flat.parking} parking ${flat.parking === 1 ? 'space' : 'spaces'} used`}, {money(quoteNight(flat, request))} a night</small>
            </h3>
            {Array.from({ length: flat.beds }, (_, i) => {
              const centre = use.beds[i]
              const bars: Bar[] = others.map((b) => ({ key: b.id, from: b.arrival, to: b.departure, tone: 'other', text: '', title: `${b.label}, ${range(b.arrival, b.departure)}` }))
              if (centre !== undefined) {
                const person = before + i + 1
                const label = request.costCentres[centre]?.label ?? ''
                bars.push({ key: 'stay', from: request.arrival, to: request.departure, tone: centre, text: request.costCentres.length > 1 ? `Person ${person}, ${label}` : `Person ${person}`, title: `Bed ${i + 1}: person ${person}, ${label}, ${range(request.arrival, request.departure)}` })
              }
              return <div className="row" key={i}><span>Bed {i + 1}</span><Track from={from} days={days} bars={bars} /></div>
            })}
          </div>
        )
      })}
      <p className="legend">Each row is one single bed, each column one night. Hatched: other bookings.</p>
    </div>
  )
}
const quoteNight = (flat: Flat, r: StayRequest) => (nightsBetween(r.arrival, r.departure) >= SETTINGS.longStayNights ? flat.longNightCents : flat.nightCents)

function reasonText(reason: Refusal, flats: Flat[]): string {
  switch (reason.kind) {
    case 'booked': return `Taken by ${reason.label.toLowerCase()}, ${range(reason.from, reason.to)}`
    case 'too_far': return `Free, but the crew fits inside ${reason.ringKm} km`
    case 'more_flats': return `Free, but the crew would need ${reason.flats} flats`
    case 'parking': return `Free, but ${reason.missing} ${reason.missing === 1 ? 'vehicle has' : 'vehicles have'} no space`
    case 'no_fit': return 'Free, but there are not enough beds around it'
    case 'costlier': {
      const swap = `instead of ${listNames(reason.swapFor.map((id) => nameOf(flats, id)))}`
      if (reason.priceCents > 0) return `Adds ${money(reason.priceCents)} a night ${swap}${reason.longerDrive ? ', and a longer drive' : ''}`
      return reason.priceCents < 0 ? `Saves ${money(-reason.priceCents)} a night ${swap}, but the drive is longer` : `Same price ${swap}, but a longer drive`
    }
  }
}

function Others({ result, flats }: { result: PlanResult; flats: Flat[] }) {
  const [all, setAll] = useState(false)
  const chosen = new Set(result.plan?.uses.map((u) => u.flatId))
  const list = result.refusals.filter((r) => !chosen.has(r.flatId))
  const shown = all ? list : list.slice(0, 7)
  return (
    <div className="others">
      <h3>Why not the other {list.length} flats</h3>
      <table>
        <thead><tr><th scope="col">Flat</th><th scope="col">Beds</th><th scope="col">To site</th><th scope="col">Reason</th></tr></thead>
        <tbody>
          {shown.map((r) => {
            const flat = flats.find((f) => f.id === r.flatId)
            return <tr key={r.flatId}><th scope="row">{flat?.name}<small>{flat?.area}</small></th><td>{flat?.beds}</td><td>{r.km} km</td><td>{reasonText(r.reason, flats)}</td></tr>
          })}
        </tbody>
      </table>
      {list.length > 7 && <button type="button" className="quiet" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</button>}
    </div>
  )
}

function Price({ quote, flats }: { quote: Quote; flats: Flat[] }) {
  const long = quote.flats[0]?.rate === 'long'
  const untaxed = quote.tax.filter((t) => t.rateBp === 0).map((t) => t.city)
  return (
    <>
      <h2>Price</h2>
      <table className="lines">
        <tbody>
          {quote.flats.map((p) => (
            <tr key={p.flatId}><th scope="row">{nameOf(flats, p.flatId)}<small>{p.nights} nights at {money(p.nightCents)}{long ? ', long stay price' : ''}</small></th><td>{money(p.netCents)}</td></tr>
          ))}
          <tr><th scope="row">Final cleaning</th><td>{money(quote.cleaningCents)}</td></tr>
          <tr className="sum"><th scope="row">Net</th><td>{money(quote.netCents)}</td></tr>
          <tr><th scope="row">VAT {formatRate(quote.vatRateBp, 'en')}</th><td>{money(quote.vatCents)}</td></tr>
          {quote.tax.filter((t) => t.rateBp > 0).map((t) => (
            <tr key={t.city + String(t.rateBp)}>
              <th scope="row">City tax {t.city} {formatRate(t.rateBp, 'en')}<small>nights {range(t.firstNight, t.lastNight)}</small></th>
              <td>{money(t.cents)}</td>
            </tr>
          ))}
          {untaxed.length > 0 && <tr><th scope="row">City tax<small>no rate set for {listNames(untaxed)}</small></th><td>{money(0)}</td></tr>}
          <tr className="total"><th scope="row">Total</th><td>{money(quote.totalCents)}</td></tr>
        </tbody>
      </table>
    </>
  )
}

function Letter({ lang, title, text, locked, onLang, onText }: { lang: Lang; title: string; text: string; locked: boolean; onLang(lang: Lang): void; onText: ((text: string) => void) | null }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="letter">
      <div className="bar-line">
        <h3>{title}</h3>
        <fieldset className="switch" disabled={locked}>
          <legend className="sr">Language of the letter</legend>
          {(['de', 'en'] as const).map((l) => (
            <label key={l}><input type="radio" name="lang" checked={lang === l} onChange={() => onLang(l)} /><span>{l === 'de' ? 'Deutsch' : 'English'}</span></label>
          ))}
        </fieldset>
      </div>
      <textarea aria-label={title} lang={lang} rows={13} value={text} readOnly={locked || !onText} onChange={(e) => onText?.(e.target.value)} />
      <button type="button" className="quiet" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true)).catch(() => setCopied(false))}>{copied ? 'Copied' : 'Copy text'}</button>
    </div>
  )
}
