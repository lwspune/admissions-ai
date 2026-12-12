// GoPost's leads (2026-10-26). GoPost, LWS's marketing app, collects every
// lead from Instagram, WhatsApp, Facebook, the website and PYQ Vault, and
// serves LWS Pune's at /api/feeds/admissions behind a shared secret. This app
// reads that feed every hour and adds each lead as New, under the same rules
// as a sheet import: one number is one lead, nothing is overwritten, siblings
// are reported. The write is `import_feed_page` (migration 0025), which moves
// the feed's cursor in the same transaction, so a run cut off half way never
// skips a lead or adds one twice.
//
// Plain data in and out. The loop at the bottom takes its database and network
// calls as arguments, so the route and the script share it and it tests
// without either.

import { normalizeMobile } from './mobile'
import { INTERESTS, MAX_NOTE, type Interest } from './leads'

/** One lead as GoPost serves it (its src/lib/domain/admissionsFeed.ts). */
export interface FeedLead {
  cursor: string
  leadAt: string
  name: string | null
  /** +91XXXXXXXXXX */
  mobile: string
  course: string | null
  /** The class they are in now, as GoPost has it: "10", "12 passed"… */
  classLevel: string | null
  channel: string
  page: string | null
  fromAd: boolean
  reason: string | null
  /** The connected account it came in on: a WhatsApp number, "@lws.pune", the "LWS Pune" Page (GoPost 0038). Absent from an older GoPost. */
  account?: string | null
  /** Already in EIS, by GoPost's last EIS check or its copy of EIS (GoPost 0039). Absent from an older GoPost. */
  inEis?: boolean
}

export interface FeedPage {
  leads: FeedLead[]
  next: string | null
}

/** One lead as `import_feed_page` takes it. */
export interface FeedRow {
  mobile: string
  name: string | null
  /** In EIS when GoPost says the number is already there; otherwise the import makes it New. */
  stage: 'in_eis' | null
  interest: Interest | null
  sourceDate: string | null
  notes: string[]
  /** The lead source it is filed under, created on first use. */
  source: string
}

const CHANNEL_LABEL: Record<string, string> = {
  instagram: 'Instagram',
  whatsapp: 'WhatsApp',
  facebook: 'Facebook',
  website: 'Website',
}

const channelLabel = (channel: string) =>
  CHANNEL_LABEL[channel] ?? channel.charAt(0).toUpperCase() + channel.slice(1)

/** The history line on a lead that arrived already in EIS. */
const IN_EIS_NOTE = 'Already in EIS when it arrived from GoPost'

/** lead_sources.name holds 1 to 80 characters. */
const MAX_SOURCE = 80

/** The last ten digits of a "+91 76206 99213", or null without ten. */
function tenDigits(text: string | null | undefined): string | null {
  const digits = (text ?? '').replace(/\D/g, '')
  return digits.length >= 10 ? digits.slice(-10) : null
}

/** "LWS Pune Website (Popup)" for a lwspune.com/.in page, null for any other page. */
function lwsWebsite(page: string | null): string | null {
  if (page === null) return 'LWS Pune Website'
  if (/popup form/i.test(page)) return 'LWS Pune Website (Popup)'
  if (/age calculator/i.test(page)) return 'LWS Pune Website (Age calculator)'
  if (/^lwspune\.(com|in)\b/i.test(page)) return 'LWS Pune Website (Form)'
  return null
}

/**
 * The source a GoPost lead is filed under, as the lead list shows it (founder,
 * 2026-12-11): the channel and the detail a telecaller acts on, which number or
 * which form. "WhatsApp (7620699213)", "Facebook (messages)", "LWS Pune Website
 * (Popup)", "PYQ Vault (quiz)". A WhatsApp chat GoPost cannot see is added there
 * by hand with its number in `page`, so the number comes from either.
 */
export function sourceName(lead: Pick<FeedLead, 'channel' | 'page' | 'fromAd'> & { account?: string | null }): string {
  const page = lead.page?.trim() || null
  const ad = lead.fromAd ? ' ad' : ''
  let name: string
  if (lead.channel === 'whatsapp') {
    const number = tenDigits(lead.account) ?? tenDigits(page)
    name = `WhatsApp${ad}${number ? ` (${number})` : ''}`
  } else if (lead.channel === 'facebook' || lead.channel === 'instagram') {
    name = `${channelLabel(lead.channel)}${ad} (messages)`
  } else if (lead.channel === 'app') {
    name = 'LWS Pune App'
  } else if (lead.channel === 'agency' && page) {
    // An outside marketer's leads (GoPost 0040), named as GoPost names them.
    name = `${page}${lead.fromAd ? ' (ad)' : ''}`
  } else if (lead.channel === 'website') {
    const vault = page && /^PYQ Vault\s*·\s*(.+)$/.exec(page)
    name = vault ? `PYQ Vault (${vault[1]!.trim()})` : (lwsWebsite(page) ?? 'Website')
  } else {
    name = `${channelLabel(lead.channel)}${ad}`
  }
  return name.slice(0, MAX_SOURCE)
}

/** "10" → "10th", "12 passed" → "12th passed"; anything else as it is. */
export function classLabel(raw: string | null): string | null {
  const text = raw?.trim()
  if (!text) return null
  const m = /^(\d{1,2})(?=\s|$)(.*)$/.exec(text)
  if (!m) return text
  const n = Number(m[1])
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'
  return `${n}${suffix}${m[2]}`
}

/** NDA or SPI when the course names exactly one of them. */
function interestFrom(course: string | null): Interest | null {
  const named = INTERESTS.filter((i) => new RegExp(`\\b${i}\\b`, 'i').test(course ?? ''))
  return named.length === 1 ? named[0]! : null
}

/** The calendar day in India: a lead at 01:30 IST is that day, not the day before. */
function istDate(iso: string): string | null {
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return null
  return new Date(t + 5.5 * 3600_000).toISOString().slice(0, 10)
}

/** A GoPost lead as an import row, or null when its number is not an Indian mobile. */
export function toFeedRow(lead: FeedLead): FeedRow | null {
  const mobile = normalizeMobile(lead.mobile)
  if (!mobile) return null
  const where = lead.page?.trim() || `${channelLabel(lead.channel)}${lead.fromAd ? ' ad' : ''}`
  const note = [classLabel(lead.classLevel), lead.course?.trim(), where, lead.reason?.trim()]
    .filter(Boolean)
    .join(' · ')
    .slice(0, MAX_NOTE)
  return {
    mobile,
    name: lead.name?.trim() || null,
    // Already in EIS (2026-12-11): straight to In EIS, so it never waits in New until the next EIS check.
    stage: lead.inEis ? 'in_eis' : null,
    interest: interestFrom(lead.course),
    sourceDate: istDate(lead.leadAt),
    notes: [...(note ? [note] : []), ...(lead.inEis ? [IN_EIS_NOTE] : [])],
    // The channel and which number or form; "GoPost" means nothing on the lead list (2026-10-26, 2026-12-11).
    source: sourceName(lead),
  }
}

// GoPost answers some page sizes with an empty page (its cursor as `next`)
// while leads wait: 500 on 2026-10-26 with 2,171 waiting, then 100 and 200 on
// 2026-10-28 with 27 waiting, while 50, 75 and 150 came back whole. Every
// hourly run read that as "nothing new". So an empty page is checked with a
// one-lead ask, and if that finds a lead the run reads on in smaller pages.
const PAGE_SIZES = [50, 25]

/** The request for one page of the feed, after `cursor` or from the top. */
export function feedPageUrl(feed: string, cursor: string | null, limit = PAGE_SIZES[0]!): string {
  const q = new URLSearchParams({ limit: String(limit) })
  if (cursor) q.set('after', cursor)
  return `${feed}?${q}`
}

/** The feed's reply, checked before anything is written. */
export function parseFeedPage(body: unknown): FeedPage {
  const b = body as { leads?: unknown; next?: unknown } | null
  if (!b || !Array.isArray(b.leads) || !(b.next === null || typeof b.next === 'string')) {
    throw new Error('GoPost’s reply is not a page of leads')
  }
  for (const l of b.leads as Partial<FeedLead>[]) {
    if (typeof l?.cursor !== 'string' || typeof l.mobile !== 'string' || typeof l.channel !== 'string' || typeof l.leadAt !== 'string') {
      throw new Error('GoPost’s reply holds a lead without a cursor, number, channel or date')
    }
  }
  return { leads: b.leads as FeedLead[], next: b.next }
}

/** The one line /leads shows a counsellor when the feed is not arriving. */
export function feedWarning(
  feed: { last_synced_at: string | null; last_error: string | null } | null,
  now: number,
): string | null {
  if (feed?.last_error) return `GoPost leads could not be fetched: ${feed.last_error}`
  if (!feed?.last_synced_at) return null
  if (now - Date.parse(feed.last_synced_at) > 3 * 3600_000) return 'GoPost leads have not been fetched for over three hours.'
  return null
}

export interface FeedCounts {
  created: number
  merged: number
  /** Numbers already on more than one lead (siblings). Not written. */
  ambiguous: string[]
}

export interface FeedDeps {
  /** Where the last run stopped. */
  cursor(): Promise<string | null>
  fetchPage(after: string | null, limit: number): Promise<FeedPage>
  /** Writes the rows and moves the cursor from `from` to `next`, together. */
  importPage(from: string | null, next: string | null, rows: FeedRow[]): Promise<FeedCounts>
  /** What importPage would do, writing nothing. */
  preview(rows: FeedRow[]): Promise<FeedCounts>
  recordError(message: string): Promise<void>
  now(): number
}

export interface SyncResult extends FeedCounts {
  pages: number
  leads: number
  skipped: number
  /** False when time ran out with pages still to read; the next run continues. */
  done: boolean
  /** True when GoPost hid waiting leads from a full page and smaller pages were read. */
  narrowed: boolean
}

export async function syncFeed(
  deps: FeedDeps,
  { dryRun = false, budgetMs = 45_000 }: { dryRun?: boolean; budgetMs?: number } = {},
): Promise<SyncResult> {
  const result: SyncResult = { pages: 0, leads: 0, skipped: 0, created: 0, merged: 0, ambiguous: [], done: false, narrowed: false }
  const start = deps.now()
  let size = 0
  try {
    let from = await deps.cursor()
    for (;;) {
      let page = await deps.fetchPage(from, PAGE_SIZES[size]!)
      while (page.leads.length === 0 && (await deps.fetchPage(from, 1)).leads.length > 0) {
        if (++size === PAGE_SIZES.length) {
          throw new Error(`GoPost answered an empty page of ${PAGE_SIZES[size - 1]} with leads still waiting`)
        }
        result.narrowed = true
        page = await deps.fetchPage(from, PAGE_SIZES[size]!)
      }
      const rows = page.leads.map(toFeedRow).filter((r): r is FeedRow => r !== null)
      const counts = dryRun ? await deps.preview(rows) : await deps.importPage(from, page.next, rows)
      result.created += counts.created
      result.merged += counts.merged
      result.ambiguous.push(...counts.ambiguous)
      result.skipped += page.leads.length - rows.length
      if (page.leads.length === 0) {
        result.done = true
        return result
      }
      result.pages++
      result.leads += page.leads.length
      from = page.next
      if (deps.now() - start > budgetMs) return result
    }
  } catch (e) {
    if (!dryRun) await deps.recordError(e instanceof Error ? e.message : String(e))
    throw e
  }
}
