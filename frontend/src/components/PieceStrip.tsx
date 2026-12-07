import type { RecoveryChange } from '../api/types'
import { withJosa } from '../lib/josa'
import './PieceStrip.css'

// Under the hole card (2026-12-02): only what the numbers below cannot say, the pieces to check
// on the spot. The strip of fabric squares and "조각 N개를 덧대요" went: unlabelled squares read
// as nothing, and the candidate tabs and the summary line already give the counts.
// Named, not counted (QA 2026-12-04: "2곳은…" left the user to find which two in the list).
export function PieceStrip({ changes, titleOf }: { changes: RecoveryChange[]; titleOf: Map<string, string> }) {
  const names = changes
    .filter((c) => c.needs_check)
    .map((c) => titleOf.get(c.substitute_id ?? c.activity_id) ?? c.activity_id)
  if (names.length === 0) return null
  return (
    <div className="piece-strip">
      <p className="piece-strip__check">
        <span aria-hidden="true" />
        {withJosa(names.join(', '), '은/는')} 그때 운영하는지 미리 알 수 없어요. 가기 전에 한 번 확인해 주세요
      </p>
    </div>
  )
}
