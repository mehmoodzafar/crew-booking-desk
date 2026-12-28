/** What the page and the Postgres worker say to each other. */
export type ToWorker = { type: 'start'; options: { pgliteWasmModule?: WebAssembly.Module; fsBundle?: Blob } } | { type: 'query'; id: number; sql: string; params: unknown[] }

export type FromWorker = { type: 'ready' } | { type: 'failed'; message: string } | { type: 'rows'; id: number; rows: unknown[] } | { type: 'error'; id: number; message: string; code: string | undefined }
