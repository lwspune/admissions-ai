// Numbers from EIS's enquiry list (its Mobile and Guardian cells), for
// mark_leads_in_eis (migration 0033). A cell may hold two numbers.

import { normalizeMobile } from './mobile'

export function eisMobiles(cells: string[]): { mobiles: string[]; unusable: string[] } {
  const mobiles = new Set<string>()
  const unusable: string[] = []
  for (const cell of cells) {
    for (const part of cell.split(/[,/;|]/)) {
      const text = part.trim()
      if (!/\d/.test(text)) continue
      const mobile = normalizeMobile(text)
      if (mobile) mobiles.add(mobile)
      else unusable.push(text)
    }
  }
  return { mobiles: [...mobiles], unusable }
}
