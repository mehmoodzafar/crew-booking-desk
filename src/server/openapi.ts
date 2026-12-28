import { z } from 'zod'
import { ROUTES, type Route } from './routes.ts'

const TEXT: Record<number, string> = { 200: 'Done', 201: 'Created', 204: 'Done, no content', 400: 'Not readable', 401: 'No valid access string', 403: 'Wrong role', 404: 'Not found', 409: 'Conflict, nothing was booked', 422: 'Values are not valid' }
const schemaOf = (type: z.ZodType) => {
  const schema: Record<string, unknown> = { ...z.toJSONSchema(type, { io: 'input', unrepresentable: 'any' }) }
  delete schema.$schema
  return schema
}
const fail = { content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } }

function operation(r: Route) {
  const names = [...r.path.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? '')
  const shape = schemaOf(r.params) as { properties?: Record<string, unknown> }
  const statuses = [...new Set([...r.statuses, 401, 403, ...(names.length > 0 || r.body ? [422] : []), ...(r.body ? [400] : [])])].sort()
  return {
    summary: r.summary,
    description: `Roles: ${r.roles}.`,
    ...(names.length > 0 && { parameters: names.map((name) => ({ name, in: 'path', required: true, schema: shape.properties?.[name] ?? { type: 'string' } })) }),
    ...(r.body && { requestBody: { required: true, content: { [r.bodyType]: { schema: schemaOf(r.body) } } } }),
    responses: Object.fromEntries(statuses.map((s) => [s, { description: TEXT[s] ?? '', ...(s >= 400 && fail) }])),
  }
}

export function openApi() {
  const paths: Record<string, Record<string, unknown>> = {}
  for (const r of ROUTES) (paths[r.path] ??= {})[r.method.toLowerCase()] = operation(r)
  return {
    openapi: '3.1.0',
    info: { title: 'Crew Booking Desk API', version: '0.1.0', description: 'Self-made demo with invented sample data. Money is whole cents, rates are basis points, days are YYYY-MM-DD.' },
    servers: [{ url: 'http://127.0.0.1:4118' }],
    security: [{ access: [] }],
    paths,
    components: {
      securitySchemes: { access: { type: 'http', scheme: 'bearer' } },
      schemas: { Error: { type: 'object', required: ['error', 'message', 'requestId'], properties: { error: { type: 'string' }, message: { type: 'string' }, requestId: { type: 'string' } } } },
    },
  }
}
