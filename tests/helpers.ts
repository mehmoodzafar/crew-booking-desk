import { PGlite } from '@electric-sql/pglite'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'
import { migratePglite, pgliteDb, type Db } from '../src/domain/db.ts'
import { addEnquiry } from '../src/domain/ops.ts'
import { rulesReader } from '../src/domain/rules-reader.ts'
import { DEMO_DAY, SAMPLES, seed, USERS, type Actor } from '../src/domain/seed.ts'
import type { CostCentre, StayRequest } from '../src/domain/types.ts'
import { sqlFiles } from '../src/server/sql-files.ts'

const user = (id: string): Actor => {
  const found = USERS.find((u) => u.id === id)
  if (!found) throw new Error(id)
  return found
}
export const JANA = user('jana') // desk
export const OLE = user('ole') // manager
export const MILENA = user('milena') // cleaning

export async function openWorld(): Promise<{ db: Db; pg: PGlite }> {
  const pg = await PGlite.create({ extensions: { btree_gist } })
  await migratePglite(pg, await sqlFiles())
  const db = pgliteDb(pg)
  await db.transaction(seed)
  for (const s of SAMPLES) await addEnquiry(db, JANA, rulesReader, { text: s.text, receivedOn: DEMO_DAY })
  return { db, pg }
}

export const ask = (people: number, arrival: string, departure: string, place = 'chemiepark-leuna', more: Partial<StayRequest> = {}): StayRequest => ({
  people, arrival, departure, vehicles: 0, splitInvoices: false, costCentres: [{ label: 'Site A', place, people }], ...more,
})
export const sites = (...list: [label: string, place: string, people: number][]): CostCentre[] => list.map(([label, place, people]) => ({ label, place, people }))

/** Small repeatable random numbers, so a failing case can be run again. */
export function random(seedNumber: number): (max: number) => number {
  let s = seedNumber
  return (max) => {
    s = (s * 1_103_515_245 + 12_345) % 2_147_483_648
    return Math.floor((s / 2_147_483_648) * max)
  }
}
