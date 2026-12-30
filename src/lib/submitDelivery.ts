/** Pauses before the second and third tries. */
const RETRY_AFTER_MS = [1500, 4000]

/**
 * Sends a finished test until the server confirms it, at most three times.
 *
 * True only when the server said yes: that is the one thing that may put
 * "Your answers have been received" on the candidate's screen. `send` gets the
 * number of the try, and a throw (a dropped connection, a timeout) is a no.
 */
export async function deliverSubmit(
  send: (attempt: number) => Promise<boolean>,
  { wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)) }: { wait?: (ms: number) => Promise<void> } = {},
): Promise<boolean> {
  for (let attempt = 1; ; attempt++) {
    try {
      if (await send(attempt)) return true
    } catch {
      /* not delivered; the next try, or the candidate, decides */
    }
    const pause = RETRY_AFTER_MS[attempt - 1]
    if (pause === undefined) return false
    await wait(pause)
  }
}
