import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { Page } from '@playwright/test'

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2' }

export interface Watch {
  /** Requests that leave the page's own folder. There should be none. */
  outside: string[]
  errors: string[]
}

/** Serves docs/ under a sub-folder, the way GitHub Pages does. No port and no network. */
export async function openPage(page: Page): Promise<Watch> {
  const watch: Watch = { outside: [], errors: [] }
  page.on('console', (m) => m.type() === 'error' && watch.errors.push(m.text()))
  page.on('pageerror', (e) => watch.errors.push(e.message))
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue()
    if (url.host !== 'pages.example' || !url.pathname.startsWith('/crew-booking-desk/')) {
      watch.outside.push(url.href)
      return route.abort()
    }
    const name = url.pathname.slice('/crew-booking-desk/'.length) || 'index.html'
    try {
      await route.fulfill({ body: await readFile(path.join('docs', name)), contentType: TYPES[path.extname(name)] ?? 'application/octet-stream' })
    } catch {
      await route.fulfill({ status: 404, body: 'missing' })
    }
  })
  await page.goto('https://pages.example/crew-booking-desk/')
  return watch
}
