import { defineConfig } from '@playwright/test'

/** Uses the Chrome that is installed here. In GitHub Actions it is Playwright's own Chromium. */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  workers: 4,
  fullyParallel: true,
  reporter: [['list']],
  use: { channel: process.env.CI ? undefined : 'chrome', locale: 'en-GB' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'phone', use: { viewport: { width: 375, height: 812 }, hasTouch: true } },
  ],
})
