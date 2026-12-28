export interface Attempt<T> {
  ready: Promise<T>
  stop(): void
}

/**
 * Starts one attempt after the other. Each gets its own limit in ms and is stopped when it does not answer.
 * An error is an answer: it ends the search, because the same start would fail again.
 */
export async function keepTrying<T>(start: () => Attempt<T>, limits: number[]): Promise<T> {
  for (const limit of limits) {
    const attempt = start()
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<'late'>((resolve) => (timer = setTimeout(() => resolve('late'), limit)))
    try {
      const first = await Promise.race([attempt.ready.then((value) => ({ value })), late])
      if (first !== 'late') return first.value
    } catch (error) {
      attempt.stop()
      throw error
    } finally {
      clearTimeout(timer)
    }
    attempt.stop()
  }
  throw new Error('it did not answer')
}
