/** Postgres runs here and not in the page, so the page always answers, whatever the database does. */
import { PGlite } from '@electric-sql/pglite'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'
import { migratePglite, type SqlFile } from '../domain/db.ts'
import { pgCode } from '../domain/errors.ts'
import type { FromWorker, ToWorker } from './postgres-messages.ts'

// The very same files the server runs. Nothing is rewritten for the browser.
const migrations = Object.entries(import.meta.glob<string>('../../db/migrations/*.sql', { query: '?raw', import: 'default', eager: true })).map(
  ([path, sql]): SqlFile => ({ name: path.split('/').at(-1) ?? path, sql }),
)
const say = (message: FromWorker) => self.postMessage(message)
const text = (error: unknown) => (error instanceof Error ? error.message : 'unknown error')
let pg: PGlite | undefined

async function start(options: Extract<ToWorker, { type: 'start' }>['options']) {
  try {
    pg = await PGlite.create({ ...options, extensions: { btree_gist } })
    await migratePglite(pg, migrations)
    say({ type: 'ready' })
  } catch (error) {
    say({ type: 'failed', message: text(error) })
  }
}

async function query({ id, sql, params }: Extract<ToWorker, { type: 'query' }>) {
  try {
    if (!pg) throw new Error('The database is not started.')
    say({ type: 'rows', id, rows: (await pg.query(sql, params)).rows })
  } catch (error) {
    say({ type: 'error', id, message: text(error), code: pgCode(error) })
  }
}

self.addEventListener('message', ({ data }: MessageEvent<ToWorker>) => void (data.type === 'start' ? start(data.options) : query(data)))
