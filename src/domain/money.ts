/** Money is whole cents. Rates are basis points: 700 is 7 percent. No floating point amounts anywhere. */
export type Cents = number

/** Rounds half up, which is what commercial rounding on German invoices means for positive amounts. */
export function percentOf(amount: Cents, rateBp: number): Cents {
  return Math.floor((amount * rateBp + 5_000) / 10_000)
}

/** Splits an amount by weights so that the parts always add up to the whole. Largest remainder first. */
export function splitCents(amount: Cents, weights: number[]): Cents[] {
  const total = weights.reduce((a, b) => a + b, 0)
  if (total <= 0) throw new Error('splitCents needs a positive total weight')
  const parts = weights.map((w) => Math.floor((amount * w) / total))
  let rest = amount - parts.reduce((a, b) => a + b, 0)
  const order = weights
    .map((w, i) => ({ i, remainder: (amount * w) % total }))
    .sort((a, b) => b.remainder - a.remainder || a.i - b.i)
  for (const { i } of order) {
    if (rest <= 0) break
    parts[i] = (parts[i] ?? 0) + 1
    rest -= 1
  }
  return parts
}

export function formatCents(amount: Cents, lang: 'de' | 'en'): string {
  return new Intl.NumberFormat(lang === 'de' ? 'de-DE' : 'en-IE', { style: 'currency', currency: 'EUR' }).format(amount / 100)
}
export const formatRate = (rateBp: number, lang: 'de' | 'en'): string =>
  `${new Intl.NumberFormat(lang === 'de' ? 'de-DE' : 'en-IE', { maximumFractionDigits: 2 }).format(rateBp / 100)}${lang === 'de' ? ' %' : '%'}`
