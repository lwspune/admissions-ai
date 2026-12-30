import { describe, expect, it, vi } from 'vitest'
import { AnswerOutbox } from './answerOutbox'

// An answer picked while the connection was down was never sent again and was
// graded as blank (2026-12-30).

type Send = (position: number, answer: string) => Promise<boolean>
const offline = () => Promise.reject(new TypeError('Failed to fetch'))
const settle = () => new Promise((r) => setTimeout(r, 0))

describe('AnswerOutbox', () => {
  it('sends an answer once when the server confirms it', async () => {
    const send = vi.fn<Send>(async () => true)
    const box = new AnswerOutbox(send)
    box.put(1, 'A')
    expect(await box.flush()).toBe(true)
    expect(send.mock.calls).toEqual([[1, 'A']])
  })

  it('keeps an answer the connection dropped and sends it on retry', async () => {
    const send = vi.fn<Send>(async () => true).mockImplementationOnce(offline)
    const box = new AnswerOutbox(send)
    box.put(3, 'C')
    await settle()
    box.retry()
    await settle()
    expect(send.mock.calls).toEqual([[3, 'C'], [3, 'C']])
    box.retry()
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('flush says no while an answer cannot get through, and yes once it has', async () => {
    let up = false
    const box = new AnswerOutbox<string>(() => (up ? Promise.resolve(true) : offline()))
    box.put(1, 'A')
    expect(await box.flush()).toBe(false)
    up = true
    expect(await box.flush()).toBe(true)
  })

  it('never lets a slow older answer land after a newer one', async () => {
    const landed: string[] = []
    const release: (() => void)[] = []
    const box = new AnswerOutbox<string>(async (_, answer) => {
      await new Promise<void>((r) => release.push(r))
      landed.push(answer)
      return true
    })
    box.put(1, 'A')
    box.put(1, 'B')
    box.put(1, 'C')
    expect(release).toHaveLength(1)
    release[0]?.()
    await settle()
    release[1]?.()
    expect(await box.flush()).toBe(true)
    expect(landed).toEqual(['A', 'C'])
  })

  it('one stuck question does not hold up the others', async () => {
    const saved: number[] = []
    const box = new AnswerOutbox<string>(async (position) => {
      if (position === 1) return offline()
      saved.push(position)
      return true
    })
    box.put(1, 'A')
    box.put(2, 'B')
    expect(await box.flush()).toBe(false)
    expect(saved).toEqual([2])
  })

  it('gives up on an answer the server refuses three times, so submitting is never stuck', async () => {
    const send = vi.fn<Send>(async () => false)
    const box = new AnswerOutbox(send)
    box.put(1, 'A')
    await settle()
    expect(await box.flush()).toBe(false)
    expect(await box.flush()).toBe(true)
    expect(send).toHaveBeenCalledTimes(3)
  })
})
