import type { RecoveryChange } from '../api/types'
import './PieceStrip.css'

// Under the hole card (2026-12-02): only what the numbers below cannot say, the pieces to check
// on the spot. The strip of fabric squares and "조각 N개를 덧대요" went: unlabelled squares read
// as nothing, and the candidate tabs and the summary line already give the counts.
export function PieceStrip({ changes }: { changes: RecoveryChange[] }) {
  const toCheck = changes.filter((c) => c.needs_check).length
  if (toCheck === 0) return null
  return (
    <div className="piece-strip">
      <p className="piece-strip__check">
        <span aria-hidden="true" />
        {toCheck}곳은 미리 알 수 없는 게 있어요. 가서 한 번 확인해 주세요
      </p>
    </div>
  )
}
