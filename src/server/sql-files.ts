import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import type { SqlFile } from '../domain/db.ts'

const DIR = path.resolve(import.meta.dirname, '../../db/migrations')

export async function sqlFiles(): Promise<SqlFile[]> {
  const names = (await readdir(DIR)).filter((name) => name.endsWith('.sql'))
  return Promise.all(names.map(async (name) => ({ name, sql: await readFile(path.join(DIR, name), 'utf8') })))
}
