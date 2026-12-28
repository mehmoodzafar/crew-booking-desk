import type { PGlite, Transaction } from '@electric-sql/pglite'

/** One open transaction. PGlite (browser, tests) and pg (server) both look like this. */
export interface Tx {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>
}
export interface Db {
  transaction<T>(run: (tx: Tx) => Promise<T>): Promise<T>
}
export interface SqlFile {
  name: string
  sql: string
}

const wrap = (tx: Transaction): Tx => ({ query: async <T,>(sql: string, params?: unknown[]) => (await tx.query<T>(sql, params)).rows })

export const pgliteDb = (pg: PGlite): Db => ({ transaction: (run) => pg.transaction((tx) => run(wrap(tx))) })

/** Runs each file once, in name order, each in its own transaction. */
export async function migratePglite(pg: PGlite, files: SqlFile[]): Promise<string[]> {
  await pg.exec('create table if not exists schema_migrations (name text primary key, at timestamptz not null default now())')
  const done = new Set((await pg.query<{ name: string }>('select name from schema_migrations')).rows.map((r) => r.name))
  const applied: string[] = []
  for (const file of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
    if (done.has(file.name)) continue
    await pg.transaction(async (tx) => {
      await tx.exec(file.sql)
      await tx.query('insert into schema_migrations (name) values ($1)', [file.name])
    })
    applied.push(file.name)
  }
  return applied
}
