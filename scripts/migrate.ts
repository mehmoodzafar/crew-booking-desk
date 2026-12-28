import { migratePg } from '../src/server/pg-db.ts'
import { sqlFiles } from '../src/server/sql-files.ts'

const url = process.env.DATABASE_URL
if (!url) throw new Error('Set DATABASE_URL to a Postgres address.')
console.log('Applied:', await migratePg(url, await sqlFiles()))
