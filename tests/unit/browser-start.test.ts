import { expect, it } from 'vitest'
import { workerDb } from '../../src/ui/browser-db.ts'
import { keepTrying } from '../../src/ui/keep-trying.ts'
import type { FromWorker, ToWorker } from '../../src/ui/postgres-messages.ts'

const never = new Promise<string>(() => undefined)
it('stops a start that never answers and begins again', async () => {
  const log: string[] = []
  const start = () => {
    const n = log.push('start')
    return { ready: n === 1 ? never : Promise.resolve('second'), stop: () => void log.push('stop') }
  }
  expect(await keepTrying(start, [10, 500])).toBe('second')
  expect(log).toEqual(['start', 'stop', 'start'])
})
it('gives up with a reason', async () => {
  await expect(keepTrying(() => ({ ready: never, stop: () => undefined }), [5, 5])).rejects.toThrow('did not answer')
  await expect(keepTrying(() => ({ ready: Promise.reject(new Error('no WebAssembly')), stop: () => undefined }), [500, 500])).rejects.toThrow('no WebAssembly')
})
it('runs browser transactions one after the other and rolls back on an error', async () => {
  const sent: string[] = []
  let answer: (event: { data: FromWorker }) => void = () => undefined
  const worker = {
    addEventListener: (_: string, listener: unknown) => (answer = listener as typeof answer),
    postMessage: (m: ToWorker) => {
      if (m.type !== 'query') return
      sent.push(m.sql)
      setTimeout(() => answer({ data: m.sql === 'bad' ? { type: 'error', id: m.id, message: 'overlap', code: '23P01' } : { type: 'rows', id: m.id, rows: [] } }), 1)
    },
  }
  const db = workerDb(worker)
  const [a, b] = await Promise.allSettled([db.transaction((tx) => tx.query('bad')), db.transaction((tx) => tx.query('good'))])
  expect(a).toMatchObject({ status: 'rejected', reason: { code: '23P01' } })
  expect(b.status).toBe('fulfilled')
  expect(sent).toEqual(['begin', 'bad', 'rollback', 'begin', 'good', 'commit'])
})
