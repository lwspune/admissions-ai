import { describe, expect, it, vi } from 'vitest'
import { deliverSubmit } from './submitDelivery'

// The test page once said "Your answers have been received" whether or not
// the request got through (2026-12-30). Only the server's yes counts now.

const noWait = { wait: async () => {} }

describe('deliverSubmit', () => {
  it('is delivered when the server says yes, and asks once', async () => {
    const send = vi.fn(async () => true)
    expect(await deliverSubmit(send, noWait)).toBe(true)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('retries after a dropped connection, numbering each try', async () => {
    const send = vi
      .fn<(attempt: number) => Promise<boolean>>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(true)
    expect(await deliverSubmit(send, noWait)).toBe(true)
    expect(send.mock.calls).toEqual([[1], [2]])
  })

  it('is not delivered when the server refuses every try', async () => {
    const send = vi.fn(async () => false)
    expect(await deliverSubmit(send, noWait)).toBe(false)
    expect(send).toHaveBeenCalledTimes(3)
  })

  it('is not delivered when every try is dropped, and never throws', async () => {
    const send = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    expect(await deliverSubmit(send, noWait)).toBe(false)
  })

  it('waits longer before each retry and not after the last', async () => {
    const wait = vi.fn(async () => {})
    await deliverSubmit(async () => false, { wait })
    expect(wait.mock.calls).toEqual([[1500], [4000]])
  })
})
