import type { Db, Tx } from '../domain/db.ts'
import { addEnquiry } from '../domain/ops.ts'
import { rulesReader } from '../domain/rules-reader.ts'
import { DEMO_DAY, SAMPLES, seed, USERS } from '../domain/seed.ts'
import { keepTrying, type Attempt } from './keep-trying.ts'
import type { FromWorker, ToWorker } from './postgres-messages.ts'

async function unpack(name: string): Promise<Response> {
  const response = await fetch(`./assets/${name}`)
  if (!response.ok || !response.body) throw new Error(`could not load ${name}`)
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip')))
}

type Options = Extract<ToWorker, { type: 'start' }>['options']

function startWorker(options: Options): Attempt<Worker> {
  const worker = new Worker(new URL('./postgres-worker.ts', import.meta.url), { type: 'module' })
  const ready = new Promise<Worker>((resolve, reject) => {
    worker.addEventListener('message', ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'ready') resolve(worker)
      if (data.type === 'failed') reject(new Error(data.message))
    })
    worker.addEventListener('error', () => reject(new Error('the worker stopped')))
  })
  worker.postMessage({ type: 'start', options } satisfies ToWorker)
  return { ready, stop: () => worker.terminate() }
}

/** One connection. Transactions wait for each other, as they would on a single Postgres connection. */
export function workerDb(worker: Pick<Worker, 'postMessage' | 'addEventListener'>): Db {
  const waiting = new Map<number, { resolve: (rows: unknown[]) => void; reject: (error: Error) => void }>()
  worker.addEventListener('message', ({ data }: MessageEvent<FromWorker>) => {
    if (data.type !== 'rows' && data.type !== 'error') return
    const call = waiting.get(data.id)
    waiting.delete(data.id)
    if (data.type === 'rows') call?.resolve(data.rows)
    else call?.reject(Object.assign(new Error(data.message), { code: data.code }))
  })
  let last = 0
  const send = (sql: string, params: unknown[] = []) =>
    new Promise<unknown[]>((resolve, reject) => {
      last += 1
      waiting.set(last, { resolve, reject })
      worker.postMessage({ type: 'query', id: last, sql, params } satisfies ToWorker)
    })
  const tx: Tx = { query: async <T,>(sql: string, params?: unknown[]) => (await send(sql, params)) as T[] }
  let queue: Promise<unknown> = Promise.resolve()
  return {
    transaction: (run) => {
      const result = queue.then(async () => {
        await send('begin')
        try {
          const value = await run(tx)
          await send('commit')
          return value
        } catch (error) {
          await send('rollback')
          throw error
        }
      })
      queue = result.catch(() => undefined)
      return result
    },
  }
}

export async function openBrowserDb(): Promise<Db> {
  let options: Options = {}
  if (import.meta.env.PROD) {
    const [pgliteWasmModule, fsBundle] = await Promise.all([
      unpack('postgres-wasm.bin').then(async (r) => WebAssembly.compile(await r.arrayBuffer())),
      unpack('postgres-data.bin').then((r) => r.blob()),
    ])
    options = { pgliteWasmModule, fsBundle }
  }
  // The download has no limit. A start takes 2 to 4 seconds, and under heavy load it sometimes never ends.
  const db = workerDb(await keepTrying(() => startWorker(options), [12_000, 25_000, 60_000]))
  await db.transaction(seed)
  const [desk] = USERS
  if (desk) for (const sample of SAMPLES) await addEnquiry(db, desk, rulesReader, { text: sample.text, receivedOn: DEMO_DAY })
  return db
}
