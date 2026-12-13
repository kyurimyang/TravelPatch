// Why "살리기" found no plan, in one line (design review 2026-12-12: the answer was a dead end with
// no reason). Filled ONLY from the engine's answer (CLAUDE.md invariant 5): a blocker the engine is
// sure of, else a "must" that stands in the way; with neither, nothing is claimed.
import type { RestoreResponse } from '../api/types'
import { describeBlocker } from '../components/BlockerList'
import { withJosa } from './josa'
import { formatTime } from './time'

type Answer = Pick<RestoreResponse, 'blockers' | 'relaxations'>

const at = (t: number | null | undefined) => (t != null ? `(${formatTime(t)})` : '')
const until = (t: number | null | undefined) => (t != null ? `${formatTime(t)}까지 ` : '')

/** A blocker about the piece being brought back: its name is already on the row. */
function aboutItself(b: Answer['blockers'][number]): string | null {
  switch (b.kind) {
    case 'reserved_in_past':
      return `예약 시각${at(b.blocking_time)}이 이미 지났어요`
    case 'reserved_in_rain':
      return '비 오는 시간에 잡힌 야외 예약이에요'
    case 'reservations_clash':
      return `앞 예약이 끝나고 이동하면 예약 시각${at(b.blocking_time)}에 닿을 수 없어요`
    case 'meal_out_of_reach':
      return `${until(b.blocking_time)}식사를 시작할 수 없어요`
    case 'out_of_reach':
      return `${until(b.blocking_time)}들를 시간이 남지 않아요`
    case 'outdoor_in_rain':
      return '야외인데 남은 시간 내내 비가 와요'
    case 'closed_no_substitute':
      return '문을 닫았고, 그 시간에 여는 비슷한 곳을 찾지 못했어요'
    default:
      return null
  }
}

/** The reason line, or null when the engine named no single cause. */
export function restoreBlockedReason(
  answer: Answer,
  activityId: string,
  titleOf: ReadonlyMap<string, string>,
): string | null {
  const title = (id: string) => titleOf.get(id) ?? '다른 곳'
  const blocker = answer.blockers?.[0]
  if (blocker) {
    if (blocker.activity_id === activityId) {
      const own = aboutItself(blocker)
      if (own) return own
    }
    return describeBlocker(blocker, title(blocker.activity_id))
  }
  const must = answer.relaxations?.[0]
  if (must) return `‘꼭’으로 고른 ${withJosa(title(must.activity_id), '을/를')} 지키면 넣을 자리가 없어요`
  return null
}
