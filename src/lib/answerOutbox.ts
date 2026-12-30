/** Refusals (the server answered, and said no) before an answer is let go. */
const MAX_REFUSALS = 3

/**
 * Answers on their way to the server. Each is kept until the server confirms
 * it, so one picked while the connection was down is sent again rather than
 * graded as blank.
 *
 * One request at a time per question: a slow older answer can then never land
 * on top of a newer one. `send` resolves to whether the server took the
 * answer, and throws when it could not be reached.
 */
export class AnswerOutbox<T> {
  private waiting = new Map<number, { answer: T; refusals: number }>()
  private sending = new Map<number, Promise<void>>()

  constructor(private send: (position: number, answer: T) => Promise<boolean>) {}

  put(position: number, answer: T): void {
    this.waiting.set(position, { answer, refusals: 0 })
    void this.push(position)
  }

  /** Sends again whatever is still unconfirmed. */
  retry(): void {
    for (const position of this.waiting.keys()) void this.push(position)
  }

  /** One more try for everything unconfirmed. True when nothing is left. */
  async flush(): Promise<boolean> {
    await Promise.all([...this.waiting.keys()].map((position) => this.push(position)))
    return this.waiting.size === 0
  }

  private push(position: number): Promise<void> {
    const busy = this.sending.get(position)
    if (busy) return busy
    const run = this.drain(position)
    this.sending.set(position, run)
    return run
  }

  private async drain(position: number): Promise<void> {
    try {
      // Loops only when a newer answer replaced the one just sent.
      for (let entry = this.waiting.get(position); entry; entry = this.waiting.get(position)) {
        const taken = await this.send(position, entry.answer)
        if (this.waiting.get(position) !== entry) continue
        // A closed test refuses for ever, and must not block submitting.
        if (!taken && ++entry.refusals < MAX_REFUSALS) return
        this.waiting.delete(position)
      }
    } catch {
      /* not reached: it stays in the box for the next retry */
    } finally {
      this.sending.delete(position)
    }
  }
}
