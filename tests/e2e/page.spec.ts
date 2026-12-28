import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { openPage, type Watch } from './static.ts'

let watch: Watch
test.beforeEach(async ({ page }) => {
  watch = await openPage(page)
})
test.afterEach(() => {
  expect(watch).toEqual({ outside: [], errors: [] })
})
const ready = (page: Page) => expect(page.getByText('Postgres is running in your browser')).toBeVisible({ timeout: 30_000 })
const tab = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name }).click()
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)

test('shows a finished result before the database is there', async ({ page }) => {
  await expect(page.getByRole('heading', { name: '8 single beds in 2 flats, free for all 21 nights' })).toBeVisible()
  await expect(page.getByRole('row', { name: /^Total/ })).toContainText('€4,048.88')
  await expect(page.getByText('Enquiries are read by rules, not by an AI model')).toBeVisible()
  await expect(page.getByText('Is arrival on 11 Jan 2027 right?')).toBeVisible()
})

test('goes from enquiry through a refused overlap to booking, cleaning, invoices and audit', async ({ page }) => {
  await ready(page)
  await page.getByRole('button', { name: /Test a clash: let a colleague book Dohle first/ }).click()
  await expect(page.getByText('Your screen does not know it yet')).toBeVisible()
  await page.getByRole('button', { name: 'Approve and book 2 flats' }).click()
  await expect(page.getByText('The database refused the overlap')).toBeVisible()
  await expect(page.getByText('Dohle: Phone booking, 30 Jan to 5 Feb 2027')).toBeVisible()
  await noSidewaysScroll(page)
  await page.getByRole('button', { name: 'Use this option' }).click()
  await expect(page.getByRole('row', { name: /^Total/ })).toContainText('€4,116.29')
  await page.getByRole('button', { name: 'Approve and book 2 flats' }).click()
  await expect(page.getByText('Booked by Jana Wirth.')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Approved offer' })).toHaveValue(/Wohnung Falke/)

  await tab(page, 'Cleaning')
  await page.getByRole('button', { name: 'Mark Amsel as clean' }).first().click()
  await expect(page.getByText('Done by Jana Wirth')).toBeVisible()
  await tab(page, 'Invoices')
  await expect(page.getByText('€4,116.29')).toBeVisible()
  await expect(page.getByRole('row', { name: /January 2027\s*Schkopau/ })).toBeVisible()
  await tab(page, 'Audit')
  await expect(page.getByText('Only the office manager reads the audit list')).toBeVisible()
  await page.getByLabel('Signed in as').selectOption('ole')
  await expect(page.getByText('approval refused')).toBeVisible()
  await noSidewaysScroll(page)
})

test('shows both Leipzig rates and switches the letter language', async ({ page }) => {
  await page.getByRole('button', { name: /Leipzig, stay across 1 March/ }).click()
  await expect(page.getByRole('row', { name: /City tax Leipzig 5%\s*nights 15 Feb to 28 Feb 2027/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /City tax Leipzig 6%\s*nights 1 Mar to 11 Mar 2027/ })).toBeVisible()
  const letter = page.getByRole('textbox', { name: 'Offer draft' })
  await expect(letter).toHaveValue(/order number 45-2207/)
  await page.locator('.switch').getByText('Deutsch').click()
  await expect(letter).toHaveValue(/Beherbergungssteuer Leipzig 6 % \(Nächte 01\.03\.2027 bis 11\.03\.2027\)/)
})

test('asks when something is unclear, and plans once the desk fills the gaps', async ({ page }) => {
  await page.getByRole('button', { name: /Halle, details unclear/ }).click()
  await expect(page.getByRole('heading', { name: /No plan yet/ })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Reply with questions' })).toHaveValue(/Wie viele Personen kommen genau/)
  await expect(page.getByRole('button', { name: /Approve/ })).toHaveCount(0)
  await page.getByLabel('People').fill('6')
  await page.getByLabel('Arrival').fill('2027-02-01')
  await page.getByLabel('Departure').fill('2027-02-03')
  await expect(page.getByText('The minimum stay is 4 nights. This one has 2.')).toBeVisible()
  await page.getByLabel('Departure').fill('2027-02-15')
  await expect(page.getByRole('heading', { name: /6 single beds in/ })).toBeVisible()
  await expect(page.getByRole('row', { name: /City tax Halle 4%/ })).toBeVisible()
})

test('reads a pasted enquiry with the keyboard only', async ({ page }) => {
  await ready(page)
  await page.getByRole('button', { name: /Paste your own enquiry/ }).focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.type('We need beds for 5 workers near Schkeuditz from 8 March for 2 weeks, one van.')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: /5 single beds in one flat, free for all 14 nights/ })).toBeVisible()
  await page.getByRole('button', { name: 'Approve and book 1 flat' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Booked by Jana Wirth.')).toBeVisible()
})

test('imports a calendar twice, shows the clash and exports the flat', async ({ page }) => {
  await ready(page)
  await tab(page, 'Calendar')
  await page.getByRole('button', { name: 'Fill in the sample file' }).click()
  await page.getByRole('button', { name: 'Read into Falke' }).click()
  await expect(page.getByText('2 new, 0 moved, 0 unchanged, 0 removed, 1 clash.')).toBeVisible()
  await page.getByRole('button', { name: 'Read into Falke' }).click()
  await expect(page.getByText('0 new, 0 moved, 2 unchanged, 0 removed, 1 clash.')).toBeVisible()
  await expect(page.getByText('Falke: portal stay 2 Feb to 9 Feb 2027 overlaps portal guest, 4 Feb to 14 Feb 2027.')).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export Falke as iCal' }).click()
  expect((await download).suggestedFilename()).toBe('flat-F07.ics')
  await noSidewaysScroll(page)
})

test('hides enquiries and prices from the cleaning team', async ({ page }) => {
  await ready(page)
  await page.getByLabel('Signed in as').selectOption('milena')
  await expect(page.getByText('sees the cleaning list only')).toBeVisible()
  await expect(page.getByText('€')).toHaveCount(0)
  await tab(page, 'Invoices')
  await expect(page.getByText('Your role is not allowed to do this.')).toBeVisible()
  await tab(page, 'Cleaning')
  await expect(page.getByRole('button', { name: /Mark Dohle as clean/ }).first()).toBeVisible()
})

test('never scrolls sideways, and buttons have names', async ({ page }) => {
  await ready(page)
  for (const name of ['Desk', 'Calendar', 'Cleaning', 'Invoices', 'Audit', 'Rules']) {
    await tab(page, name)
    await page.waitForTimeout(150)
    await noSidewaysScroll(page)
    expect(await page.locator('button, a').evaluateAll((all) => all.filter((b) => !(b.textContent || b.getAttribute('aria-label'))).length)).toBe(0)
  }
})

test('has no blocked words, no long dashes on the page and only relative addresses', async ({ page }) => {
  const files = [...(await readdir('docs')), ...(await readdir('docs/assets')).map((f) => path.join('assets', f))].filter((f) => /\.(?:html|js|css|svg)$/.test(f))
  for (const f of files) expect((await readFile(path.join('docs', f), 'utf8')).match(/whatsapp|telegram|skype|discord|mailto:/i), f).toBeNull()
  expect(await readFile('docs/index.html', 'utf8')).not.toMatch(/(?:src|href)="\//)
  await ready(page)
  for (const name of ['Desk', 'Calendar', 'Cleaning', 'Invoices', 'Audit', 'Rules']) {
    await tab(page, name)
    expect(await page.locator('body').innerText()).not.toMatch(/[\u2013\u2014]/)
  }
})

test('answers a group that is too big instead of keeping the old plan', async ({ page }) => {
  await ready(page)
  await page.getByRole('button', { name: /Paste your own enquiry/ }).click()
  await page.locator('textarea').first().fill('60 Monteure ab 11.01.2027 für 2 Wochen Leuna')
  await page.getByRole('button', { name: 'Read enquiry' }).click()
  await expect(page.getByRole('heading', { name: 'Not enough free beds for 60 people on all 14 nights.' })).toBeVisible()
})
