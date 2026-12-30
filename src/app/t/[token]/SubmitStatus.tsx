import { btn } from '@/components/ui'
import type { CandidateText } from '@/lib/candidateText'
import { Shell } from './Shell'

const lead = 'mt-2 text-[15px] leading-relaxed text-slate-600'

/** Between pressing Submit and the server's yes: on its way, or not through. */
export function SubmitStatus({
  t,
  failed,
  onRetry,
}: {
  t: Pick<CandidateText, 'sending' | 'unsent'>
  failed: boolean
  onRetry: () => void
}) {
  if (!failed) {
    return (
      <Shell title={t.sending.title} icon="clock" tone="brand">
        <p role="status" className={lead}>
          {t.sending.body}
        </p>
      </Shell>
    )
  }
  return (
    <Shell title={t.unsent.title} icon="alert" tone="warning">
      <p role="alert" className={lead}>
        {t.unsent.body}
      </p>
      <button type="button" className={`${btn('primary', 'lg')} mt-6 w-full`} onClick={onRetry}>
        {t.unsent.retry}
      </button>
    </Shell>
  )
}
