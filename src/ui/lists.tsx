import { useEffect, useState } from 'react'
import { formatDay, formatMonth, formatShort } from '../domain/dates.ts'
import type { Db } from '../domain/db.ts'
import { formatCents, formatRate } from '../domain/money.ts'
import { finishCleaning, listAudit, listCleaning, listInvoices, listOffers, type AuditEntry, type CleaningTask, type Offer } from '../domain/ops.ts'
import type { Invoice } from '../domain/pricing.ts'
import { DEMO_DAY, type Actor } from '../domain/seed.ts'
import { CITY_TAX, SETTINGS } from '../domain/settings.ts'
import type { Session, Tab } from './app.tsx'
import { message } from './desk.tsx'

const money = (cents: number) => formatCents(cents, 'en')

/** Loads from the database as the current user. A refusal is shown as text, because it is a normal answer. */
export function useLoad<T>(session: Session, load: (db: Db, actor: Actor) => Promise<T>): { data: T | null; problem: string; reload(): void } {
  const { db, actor } = session
  const [round, setRound] = useState(0)
  const [answer, setAnswer] = useState<{ actor: string; data: T | null; problem: string } | null>(null)
  useEffect(() => {
    if (!db) return
    let live = true
    load(db, actor).then(
      (data) => live && setAnswer({ actor: actor.id, data, problem: '' }),
      (error: unknown) => live && setAnswer({ actor: actor.id, data: null, problem: message(error) }),
    )
    return () => {
      live = false
    }
  }, [db, actor, load, round])
  const mine = answer?.actor === actor.id ? answer : null
  return { data: mine?.data ?? null, problem: mine?.problem ?? '', reload: () => setRound((n) => n + 1) }
}

export function Waiting({ session, problem }: { session: Session; problem: string }) {
  if (problem) return <p className="empty">{problem} {session.actor.name} is signed in. You can switch the user at the top right.</p>
  return <p className="empty" role="status">{session.db ? 'Loading.' : 'Waiting for the database. It needs a few seconds on the first visit.'}</p>
}

export function CleaningView({ session }: { session: Session }) {
  const { data, problem, reload } = useLoad<CleaningTask[]>(session, listCleaning)
  const [failed, setFailed] = useState('')
  if (!data) return <Waiting session={session} problem={problem} />
  const done = async (id: number) => {
    if (!session.db) return
    try {
      await finishCleaning(session.db, session.actor, id)
      setFailed('')
      reload()
    } catch (error) {
      setFailed(message(error))
    }
  }
  return (
    <section className="page">
      <h2>Cleaning</h2>
      <p>One task for each departure, made in the same transaction as the booking. Names of customers and prices are not on this list.</p>
      {failed && <p className="box bad" role="alert">{failed}</p>}
      <table className="wide-table">
        <thead><tr><th scope="col">Due</th><th scope="col">Flat</th><th scope="col">Beds</th><th scope="col">Next arrival</th><th scope="col">Status</th></tr></thead>
        <tbody>
          {data.map((t) => (
            <tr key={t.id}>
              <td data-label="Due">{formatShort(t.dueOn, 'en')}</td>
              <th scope="row">{t.flatName}<small>{t.area}</small></th>
              <td data-label="Beds">{t.beds}</td>
              <td data-label="Next arrival">{t.nextArrival === null ? 'none planned' : t.nextArrival === t.dueOn ? <strong className="same-day">same day</strong> : formatShort(t.nextArrival, 'en')}</td>
              <td data-label="Status">{t.doneBy ? `Done by ${t.doneBy}` : <button type="button" className="quiet" onClick={() => void done(t.id)}>Mark {t.flatName} as clean</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

const loadInvoices = async (db: Db, actor: Actor): Promise<{ offer: Offer; invoices: Invoice[] }[]> => {
  const offers = (await listOffers(db, actor)).filter((o) => o.status === 'approved')
  return Promise.all(offers.map(async (offer) => ({ offer, invoices: await listInvoices(db, actor, offer.id) })))
}

export function InvoicesView({ session, onTab }: { session: Session; onTab(tab: Tab): void }) {
  const { data, problem } = useLoad(session, loadInvoices)
  if (!data) return <Waiting session={session} problem={problem} />
  return (
    <section className="page">
      <h2>Monthly invoices</h2>
      <p>A preview, added up by the database from one row per person and night. Accommodation tax is a separate line without VAT.</p>
      {data.length === 0 && <p className="empty">No offer is approved yet. Approve one on the desk and its invoices appear here. <button type="button" className="quiet" onClick={() => onTab('Desk')}>Go to the desk</button></p>}
      {data.map(({ offer, invoices }) => (
        <div key={offer.id} className="invoice-group">
          <h3>Offer {offer.id}, {offer.request.people} people, approved by {offer.approvedBy}</h3>
          <table className="wide-table money">
            <thead><tr><th scope="col">Month and site</th><th scope="col">Bed nights</th><th scope="col">Lodging</th><th scope="col">Cleaning</th><th scope="col">VAT {formatRate(offer.quote.vatRateBp, 'en')}</th><th scope="col">City tax</th><th scope="col">Total</th></tr></thead>
            <tbody>
              {invoices.map((i) => (
                <tr key={i.month + i.costCentre}>
                  <th scope="row">{formatMonth(i.month, 'en')}<small>{i.costCentre}</small></th>
                  <td data-label="Bed nights">{i.bedNights}</td><td data-label="Lodging">{money(i.lodgingCents)}</td><td data-label="Cleaning">{money(i.cleaningCents)}</td>
                  <td data-label="VAT">{money(i.vatCents)}</td><td data-label="City tax">{money(i.taxCents)}</td><td data-label="Total"><strong>{money(i.totalCents)}</strong></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><th scope="row" colSpan={6}>Same as the offer to the cent</th><td><strong>{money(invoices.reduce((s, i) => s + i.totalCents, 0))}</strong></td></tr></tfoot>
          </table>
        </div>
      ))}
    </section>
  )
}

export function AuditView({ session }: { session: Session }) {
  const { data, problem } = useLoad<AuditEntry[]>(session, listAudit)
  // The log stores ids. People know the flats by name.
  const named = (text: string) => text.replace(/\bF\d\d\b/g, (id) => session.board.flats.find((f) => f.id === id)?.name ?? id)
  if (!data) return <Waiting session={session} problem={problem ? `${problem} Only the office manager reads the audit list.` : ''} />
  return (
    <section className="page">
      <h2>Audit list</h2>
      <p>Who did what. The database refuses every change and every deletion here, and no customer text is copied into it.</p>
      <table className="wide-table">
        <thead><tr><th scope="col">Time</th><th scope="col">Who</th><th scope="col">What</th><th scope="col">Detail</th></tr></thead>
        <tbody>
          {data.map((e) => (
            <tr key={e.id}>
              <td data-label="Time">{new Date(e.at).toLocaleTimeString('en-GB')}</td><td data-label="Who">{e.actor}</td>
              <th scope="row">{e.action}<small>{named(e.subject)}</small></th><td data-label="Detail">{named(e.detail)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

export function RulesView() {
  return (
    <section className="page prose">
      <h2>Rules behind the price</h2>
      <p>Checked on 28 December 2026. This is a demo and not tax advice.</p>
      <h3>Accommodation tax, by the date of each night</h3>
      <table className="wide-table">
        <thead><tr><th scope="col">City</th><th scope="col">From</th><th scope="col">Rate</th><th scope="col">Source</th></tr></thead>
        <tbody>
          {CITY_TAX.map((r) => (
            <tr key={r.city + r.from}><th scope="row">{r.city}</th><td data-label="From">{formatDay(r.from, 'en')}</td><td data-label="Rate">{formatRate(r.rateBp, 'en')}</td><td data-label="Source"><a href={r.source}>{new URL(r.source).hostname}</a></td></tr>
          ))}
        </tbody>
      </table>
      <p>The tax is taken per person and night from the price including VAT, and cut to the full cent. Both cities write it that way. It carries no VAT itself. Work trips are not exempt: neither list of exemptions names them.</p>
      <p>The 6% rate is a council decision of 16 December 2026, taken from a local news report. The city page still showed 5% on the day of the check. Other towns have no rate here because none was found, so check them before real use.</p>
      <h3>Settings of this demo</h3>
      <dl>
        <dt>Minimum stay</dt><dd>{SETTINGS.minimumNights} nights. Invented house rule.</dd>
        <dt>Long stay price</dt><dd>From {SETTINGS.longStayNights} nights, for the whole stay. Invented house rule.</dd>
        <dt>VAT on lodging and final cleaning</dt><dd>{formatRate(SETTINGS.lodgingVatBp, 'en')}, <a href="https://www.gesetze-im-internet.de/ustg_1980/__12.html">section 12 (2) no. 11 of the VAT act</a>.</dd>
        <dt>Cleaning counts for the accommodation tax</dt><dd>Yes, spread evenly over the nights. The Leipzig FAQ names cleaning. Assumed to be the same in Halle.</dd>
        <dt>Stay across 1 March 2027 in Leipzig</dt><dd>Every night has the rate of its own date. Assumption, because no transition rule was found.</dd>
        <dt>Longest stay</dt><dd>{SETTINGS.maximumMonths} months. Other tax rules start after that, so the desk refuses to price it.</dd>
        <dt>Search around the site</dt><dd>{SETTINGS.searchRingsKm.join(', then ')} km. Distances are straight lines times {SETTINGS.roadFactor}, not a route planner.</dd>
        <dt>Demo day</dt><dd>{formatDay(DEMO_DAY, 'en')}. Fixed, so that the samples always give the same result.</dd>
      </dl>
    </section>
  )
}
