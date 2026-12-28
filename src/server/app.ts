import { randomUUID } from 'node:crypto'
import Fastify, { type FastifyInstance } from 'fastify'
import type { Day } from '../domain/dates.ts'
import type { Db } from '../domain/db.ts'
import { AppError, STATUS, type ErrorCode } from '../domain/errors.ts'
import type { EnquiryReader } from '../domain/reader.ts'
import { rulesReader } from '../domain/rules-reader.ts'
import { actorFrom } from './access.ts'
import { openApi } from './openapi.ts'
import { ROUTES } from './routes.ts'

export interface LogLine {
  requestId: string
  method: string
  /** The route pattern, never the full address, so no value from a request ends up in the log. */
  route: string
  status: number
  ms: number
  role?: string
  error?: string
}

export interface AppOptions {
  db: Db
  today: () => Day
  log: (line: LogLine) => void
  reader?: EnquiryReader
}

export function buildApp({ db, today, log, reader = rulesReader }: AppOptions): FastifyInstance {
  const app = Fastify({ logger: false, bodyLimit: 600_000, genReqId: () => randomUUID() })
  const facts = new WeakMap<object, { role?: string; error?: string }>()
  app.addContentTypeParser('text/calendar', { parseAs: 'string' }, (_request, body, done) => done(null, body))

  app.addHook('onRequest', async (request, reply) => {
    facts.set(request, {})
    void reply.header('x-request-id', request.id).header('x-content-type-options', 'nosniff').header('cache-control', 'no-store')
  })
  app.addHook('onResponse', async (request, reply) => {
    log({ requestId: request.id, method: request.method, route: request.routeOptions.url ?? 'unknown', status: reply.statusCode, ms: Math.round(reply.elapsedTime), ...facts.get(request) })
  })

  app.setErrorHandler((error: unknown, request, reply) => {
    const known = error instanceof AppError
    // Fastify's own refusals: broken JSON, wrong content type, body too large.
    const own = typeof error === 'object' && error !== null && 'statusCode' in error && typeof error.statusCode === 'number' && error.statusCode < 500 ? error.statusCode : null
    const code: ErrorCode | 'bad_request' = known ? error.code : own ? 'bad_request' : 'server'
    // Only the name of the error is logged. Database messages can contain customer data.
    facts.set(request, { ...facts.get(request), error: known ? error.code : error instanceof Error ? error.name : 'unknown' })
    const message = known ? error.message : own ? 'The request could not be read.' : 'Something went wrong. The request id helps to find it.'
    void reply.status(own ?? STATUS[code as ErrorCode]).send({ error: code, message, requestId: request.id })
  })
  app.setNotFoundHandler((request, reply) => void reply.status(404).send({ error: 'not_found', message: 'This address does not exist.', requestId: request.id }))

  app.get('/health', async () => {
    await db.transaction((tx) => tx.query('select 1'))
    return { ok: true }
  })
  app.get('/openapi.json', async () => openApi())

  for (const route of ROUTES) {
    app.route({
      method: route.method,
      url: route.path.replace(/\{(\w+)\}/g, ':$1'),
      handler: async (request, reply) => {
        const actor = await actorFrom(db, request.headers.authorization)
        facts.set(request, { role: actor.role })
        const params = route.params.safeParse(request.params)
        const body = route.body?.safeParse(request.body)
        if (!params.success) throw new AppError('invalid', 'The address contains a value that is not valid.')
        if (body && !body.success) throw new AppError('invalid', body.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join(' '))
        const answer = await route.run({ db, actor, reader, today: today(), params: params.data, body: body?.data ?? null })
        void reply.status(answer.status)
        if (answer.type) void reply.type(answer.type)
        return answer.body === null ? reply.send() : reply.send(answer.body)
      },
    })
  }
  return app
}
