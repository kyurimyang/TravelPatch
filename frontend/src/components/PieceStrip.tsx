import type { RecoveryChange } from '../api/types'
import { withJosa } from '../lib/josa'
import './PieceStrip.css'

// Under the hole card (2026-12-02): only what the numbers below cannot say, the pieces to check
// on the spot. The strip of fabric squares and "조각 N개를 덧대요" went: unlabelled squares read
// as nothing, and the candidate tabs and the summary line already give the counts.
// Named, not counted (QA 2026-12-04: "2곳은…" left the user to find which two in the list).
// Why a piece is marked (QA 2026-12-07: tired, all eight pieces were told "그때 운영하는지 미리 알
// 수 없어요" when the engine meant "not known how much walking"). Long lists name two and count.
export type CheckReason = 'walking' | 'rain' | 'open'
const WHY: Record<CheckReason, string> = {
  walking: '얼마나 걷는 곳인지 몰라 그대로 뒀어요. 힘들면 가서 짧게 보세요',
  rain: '비 올 때 실내인지 알 수 없어요. 가기 전에 한 번 확인해 주세요',
  open: '그때 운영하는지 미리 알 수 없어요. 가기 전에 한 번 확인해 주세요',
}

export function PieceStrip({
  changes,
  titleOf,
  reason = 'open',
}: {
  changes: RecoveryChange[]
  titleOf: Map<string, string>
  reason?: CheckReason
}) {
  const names = changes
    .filter((c) => c.needs_check)
    .map((c) => titleOf.get(c.substitute_id ?? c.activity_id) ?? c.activity_id)
  if (names.length === 0) return null
  const said = names.length > 3 ? `${names.slice(0, 2).join(', ')} 외 ${names.length - 2}곳` : names.join(', ')
  return (
    <div className="piece-strip">
      <p className="piece-strip__check">
        <span aria-hidden="true" />
        {withJosa(said, '은/는')} {WHY[reason]}
      </p>
    </div>
  )
}
