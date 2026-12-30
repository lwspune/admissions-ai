import { describe, expect, it } from 'vitest'
import { parseNumericAnswer } from './numericAnswer'

// "16 cm" was shown as answered, refused by the server and graded as blank,
// 18 times in 7 tests before 2026-12-30.

describe('parseNumericAnswer', () => {
  it.each([
    ['16', 16],
    [' 2.7 ', 2.7],
    ['16.', 16],
    ['.5', 0.5],
    ['-3', -3],
    ['0', 0],
  ])('reads %j', (typed, value) => expect(parseNumericAnswer(typed)).toBe(value))

  it.each(['', '   '])('reads %j as blank', (typed) => expect(parseNumericAnswer(typed)).toBeNull())

  it.each(['16 cm', '10km/h', '20%', 'd=5', '2D', '17,18', '9:30 am', '1/2', '1e3', '0x1F', '-', '.'])(
    'refuses %j rather than guessing',
    (typed) => expect(parseNumericAnswer(typed)).toBe('invalid'),
  )
})
