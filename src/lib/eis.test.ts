import { describe, it, expect } from 'vitest'
import { eisMobiles } from './eis'

// EIS's enquiry list, read in the marketing engine's "update leads": its
// Mobile and Guardian cells become the numbers mark_leads_in_eis takes.

describe('numbers from EIS cells', () => {
  it('normalises each number to 10 digits, once', () => {
    expect(eisMobiles(['+91 98000 00001', '098000 00002', '9800000001'])).toEqual({
      mobiles: ['9800000001', '9800000002'],
      unusable: [],
    })
  })

  it('reads two numbers in one cell', () => {
    expect(eisMobiles(['9800000003 / 9800000004', '9800000005, 9800000006']).mobiles).toEqual([
      '9800000003',
      '9800000004',
      '9800000005',
      '9800000006',
    ])
  })

  it('skips blank cells and reports what is not a mobile', () => {
    expect(eisMobiles(['', '  ', '-', '12345', '02024567890'])).toEqual({
      mobiles: [],
      unusable: ['12345', '02024567890'],
    })
  })
})
