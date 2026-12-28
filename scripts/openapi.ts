import { writeFile } from 'node:fs/promises'
import { openApi } from '../src/server/openapi.ts'

await writeFile('openapi.json', `${JSON.stringify(openApi(), null, 2)}\n`)
console.log('openapi.json written')
