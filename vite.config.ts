import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const pgliteDist = path.dirname(createRequire(import.meta.url).resolve('@electric-sql/pglite'))

/** Postgres is about 16 MB. Packed here and unpacked in the browser it is about 5 MB on the wire. */
const packedPostgres = (): Plugin => ({
  name: 'packed-postgres',
  apply: 'build',
  generateBundle(_, bundle) {
    // The unpacked originals are never requested, so they do not need to be published.
    for (const file of Object.keys(bundle)) if (/pglite-[\w-]+\.(?:wasm|data)$/.test(file)) Reflect.deleteProperty(bundle, file)
    for (const [file, name] of [['pglite.wasm', 'postgres-wasm.bin'], ['pglite.data', 'postgres-data.bin']] as const) {
      this.emitFile({ type: 'asset', fileName: `assets/${name}`, source: gzipSync(readFileSync(path.join(pgliteDist, file)), { level: 9 }) })
    }
  },
})

export default defineConfig({
  base: './',
  plugins: [react(), packedPostgres()],
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  worker: { format: 'es', plugins: () => [packedPostgres()] },
  build: { outDir: 'docs', emptyOutDir: true, target: 'es2023', chunkSizeWarningLimit: 900 },
  server: { host: '127.0.0.1', port: 4117, strictPort: true },
  preview: { host: '127.0.0.1', port: 4117, strictPort: true },
})
