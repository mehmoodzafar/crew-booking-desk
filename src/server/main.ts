import { PGlite } from '@electric-sql/pglite'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'
import { migratePglite, pgliteDb, type Db } from '../domain/db.ts'
import { DEMO_DAY, seed } from '../domain/seed.ts'
import { issueForAll } from './access.ts'
import { buildApp } from './app.ts'
import { migratePg, pgDb } from './pg-db.ts'
import { sqlFiles } from './sql-files.ts'

/** With DATABASE_URL this uses a real Postgres server. Without it, a throwaway one inside this process. */
async function open(): Promise<Db> {
  const url = process.env.DATABASE_URL
  if (url) {
    await migratePg(url, await sqlFiles())
    return pgDb(url).db
  }
  const pg = await PGlite.create({ extensions: { btree_gist } })
  await migratePglite(pg, await sqlFiles())
  return pgliteDb(pg)
}

const db = await open()
const [found] = await db.transaction((tx) => tx.query<{ n: number }>('select count(*)::int as n from users'))
if (!found?.n) {
  await db.transaction(seed)
  // Shown once, on first start only. The database keeps the hashes.
  console.log('Access strings for this demo:', await issueForAll(db))
}
const app = buildApp({ db, today: () => DEMO_DAY, log: (line) => console.log(JSON.stringify(line)) })
await app.listen({ host: '127.0.0.1', port: Number(process.env.PORT ?? 4118) })
console.log('API on http://127.0.0.1:4118, description at /openapi.json')
