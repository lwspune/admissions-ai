// Leads already in EIS move to In EIS (migration 0033).
//
//   npm run leads:eis -- --org=lws-pune --file=<numbers.json> --dry-run   counts by stage, writes nothing
//   npm run leads:eis -- --org=lws-pune --file=<numbers.json>             moves them
//
// The file is a JSON array of EIS's Mobile and Guardian cells, the same file
// GoPost's `leads:eis` takes, written during the marketing engine's "update
// leads". Every lead of the org with one of those numbers moves, from any stage.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { eisMobiles } from '../src/lib/eis'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CHUNK = 1000

const env = Object.fromEntries(
  readFileSync(join(ROOT, '.env.local'), 'utf8')
    .split('\n')
    .filter((l) => l.trim() && !l.startsWith('#') && l.includes('='))
    .map((l) => {
      const i = l.indexOf('=')
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()] as const
    }),
)

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)

async function main(): Promise<number> {
  const dryRun = process.argv.includes('--dry-run')
  const slug = arg('org')
  const file = arg('file')
  if (!slug || !file) {
    console.error('Usage: npm run leads:eis -- --org=<slug> --file=<numbers.json> [--dry-run]')
    return 1
  }
  const cells: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!Array.isArray(cells) || cells.some((c) => typeof c !== 'string')) {
    console.error('The file must be a JSON array of strings.')
    return 1
  }
  const { mobiles, unusable } = eisMobiles(cells as string[])

  const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } })
  const { data: org, error: orgError } = await db.from('organizations').select('id, name').eq('slug', slug).single()
  if (orgError || !org) {
    console.error(`No org "${slug}".`)
    return 1
  }

  let moved = 0
  const from = new Map<string, number>()
  for (let i = 0; i < mobiles.length; i += CHUNK) {
    const { data, error } = await db.rpc('mark_leads_in_eis', {
      p_org: org.id,
      p_mobiles: mobiles.slice(i, i + CHUNK),
      p_dry_run: dryRun,
    })
    if (error) {
      console.error(`mark_leads_in_eis: ${error.message}${moved ? ` (${moved} already moved)` : ''}`)
      return 1
    }
    const result = data as { moved: number; from: Record<string, number> }
    moved += result.moved
    for (const [stage, n] of Object.entries(result.from)) from.set(stage, (from.get(stage) ?? 0) + n)
  }

  console.log(`${org.name}: ${mobiles.length} EIS numbers${unusable.length ? `, ${unusable.length} cells not a mobile` : ''}.`)
  console.log(`${dryRun ? 'Would move' : 'Moved'} ${moved} lead(s) to In EIS${moved ? ':' : '.'}`)
  for (const [stage, n] of [...from].sort((a, b) => b[1] - a[1])) console.log(`  from ${stage}: ${n}`)
  return 0
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
  },
)
