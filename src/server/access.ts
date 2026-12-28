import { createHash, randomBytes } from 'node:crypto'
import type { Db } from '../domain/db.ts'
import { AppError } from '../domain/errors.ts'
import { USERS, type Actor } from '../domain/seed.ts'

const hash = (value: string): string => createHash('sha256').update(value).digest('hex')

/** The random access string is shown once and only its hash is stored. */
export async function issueAccess(db: Db, userId: string): Promise<string> {
  const value = `cbd_${randomBytes(24).toString('base64url')}`
  const rows = await db.transaction((tx) => tx.query('update users set access_hash = $2 where id = $1 returning id', [userId, hash(value)]))
  if (rows.length === 0) throw new Error(`No user ${userId}`)
  return value
}

export async function actorFrom(db: Db, header: string | undefined): Promise<Actor> {
  const value = /^Bearer ([\w-]{20,100})$/.exec(header ?? '')?.[1]
  const [actor] = value ? await db.transaction((tx) => tx.query<Actor>('select id, name, role from users where access_hash = $1', [hash(value)])) : []
  if (!actor) throw new AppError('unauthenticated', 'Send a valid access string as "Authorization: Bearer ...".')
  return actor
}

export const issueForAll = async (db: Db): Promise<Record<string, string>> => {
  const issued: Record<string, string> = {}
  for (const user of USERS) issued[user.id] = await issueAccess(db, user.id)
  return issued
}
