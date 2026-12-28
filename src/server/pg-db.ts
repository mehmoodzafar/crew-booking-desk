import pg from 'pg'
import type { Db, SqlFile, Tx } from '../domain/db.ts'

const wrap = (client: pg.PoolClient | pg.Client): Tx => ({ query: async <T,>(sql: string, params?: unknown[]) => (await client.query(sql, params)).rows as T[] })

/** A real Postgres server: local, hosted, or the one in CI. */
export function pgDb(url: string): { db: Db; end(): Promise<void> } {
  const pool = new pg.Pool({ connectionString: url, max: 10 })
  return {
    end: () => pool.end(),
    db: {
      transaction: async (run) => {
        const client = await pool.connect()
        let broken: Error | undefined
        try {
          await client.query('begin')
          const result = await run(wrap(client))
          await client.query('commit')
          return result
        } catch (error) {
          await client.query('rollback').catch((e: Error) => (broken = e))
          throw error
        } finally {
          client.release(broken)
        }
      },
    },
  }
}

export async function migratePg(url: string, files: SqlFile[]): Promise<string[]> {
  const client = new pg.Client({ connectionString: url })
  await client.connect()
  try {
    // Two servers that start together wait for each other here.
    await client.query('select pg_advisory_lock(711)')
    await client.query('create table if not exists schema_migrations (name text primary key, at timestamptz not null default now())')
    const done = new Set((await client.query<{ name: string }>('select name from schema_migrations')).rows.map((r) => r.name))
    const applied: string[] = []
    for (const file of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
      if (done.has(file.name)) continue
      await client.query('begin')
      await client.query(file.sql)
      await client.query('insert into schema_migrations (name) values ($1)', [file.name])
      await client.query('commit')
      applied.push(file.name)
    }
    return applied
  } finally {
    await client.end()
  }
}
