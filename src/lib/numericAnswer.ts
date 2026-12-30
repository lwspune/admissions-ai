/**
 * A typed answer on the admissions test: a plain number, null when blank,
 * 'invalid' for anything else. A unit is refused, not stripped: the candidate
 * is told while they can still fix it, and nobody guesses what "17,18" meant.
 */
export function parseNumericAnswer(typed: string): number | null | 'invalid' {
  const s = typed.trim()
  if (s === '') return null
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : 'invalid'
}
