import { NextResponse, type NextRequest } from 'next/server'
import { bearerMatches } from '@/lib/bearer'
import { serviceClient } from '@/server/supabase'
import { submitExpired } from '@/server/attempt'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Submits finished tests whose link expired before a submit reached us
 * (migration 0034). Called by pg_cron through pg_net, only when there is one,
 * as a POST carrying `Authorization: Bearer $CRON_SECRET`.
 *
 * `/api/cron/` is in the middleware's PUBLIC list, so the secret is the only
 * door.
 */
export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret) {
    console.error('submit-expired: CRON_SECRET is not set; refusing to run')
    return NextResponse.json({ error: 'not configured' }, { status: 503 })
  }
  if (!bearerMatches(req.headers.get('authorization'), secret)) {
    return NextResponse.json({ error: 'not found' }, { status: 404 })
  }

  try {
    const { submitted, failed } = await submitExpired(serviceClient())
    console.warn(`submit-expired: submitted=${submitted} failed=${failed}`)
    return NextResponse.json({ ok: failed === 0, submitted, failed }, { status: failed === 0 ? 200 : 500 })
  } catch (error) {
    console.error('submit-expired failed:', error)
    return NextResponse.json({ error: 'submit failed' }, { status: 500 })
  }
}
