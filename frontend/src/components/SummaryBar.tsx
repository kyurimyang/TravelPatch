import type { RecoveryResult } from '../api/types'
import { patchStats } from '../lib/patchText'
import './SummaryBar.css'

// What this patch does to the day: a big number with a word under each (2026-12-11; before, one
// "84% 그대로 × 2곳은 … × 5분 일찍" line that wrapped into two). Same facts as lib/patchText.
export function SummaryBar({ result, dayRate }: { result: RecoveryResult; dayRate?: number | null }) {
  const stats = patchStats(result, dayRate)
  return (
    <dl className="summary-bar" aria-label="이 패치를 하면">
      {stats.map((s) => (
        <div key={s.label}>
          <dt>{s.label}</dt>
          <dd>{s.value}</dd>
        </div>
      ))}
    </dl>
  )
}
