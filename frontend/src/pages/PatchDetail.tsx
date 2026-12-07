import { useEffect } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { OP_LABEL } from '../components/DiffRow'
import { StateCard } from '../components/StateCard'
import { useFlowTitle } from '../layout/flowTitle'
import { holeArt } from '../lib/holeArt'
import { goBack } from '../lib/nav'
import { byTime, changeLine } from '../lib/patchLine'
import type { PatchChange, SavedPatch } from '../lib/patches'
import { strategyLabel } from '../lib/strategy'
import { formatDate } from '../lib/time'
import { usePlaceNames } from '../lib/usePlaceNames'
import { dayKept } from '../lib/kept'
import { tripNow } from '../lib/today'
import { formatTime } from '../lib/time'
import { useTrip, type Trip } from '../store/trip'
import './PatchDetail.css'

// "/trips/:id/patches/:patchId" (2026-12-02): a stitched patch, opened again from today's fabric
// or the patch book. What changed and why, and "실 풀기" where it can still be taken off.

/** Why this patch cannot be taken off, or null when it can (same rules as lib/patches undoPatch). */
function undoBlock(trip: Trip, patch: SavedPatch, today: string): string | null {
  if (patch.date < today) return '지난 날의 패치는 여행 기록으로 남아요.'
  const sameDay = trip.patches.filter((p) => p.date === patch.date)
  if (sameDay[sameDay.length - 1]?.id !== patch.id) return '이날 나중에 덧댄 패치부터 풀어야 풀 수 있어요.'
  return null
}

export default function PatchDetail() {
  const { id, patchId } = useParams()
  const navigate = useNavigate()
  const { trip: current, trips, selectTrip, unstitch } = useTrip()
  const trip = trips.find((t) => t.id === id) ?? null
  const now = tripNow(trip)
  const patch = trip?.patches.find((p) => p.id === patchId) ?? null
  // "실 풀기" works on the trip being looked at: open this one (from the patch book it may not be).
  useEffect(() => {
    if (trip && current?.id !== trip.id) selectTrip(trip.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip?.id])
  useFlowTitle('덧댄 패치')
  // A stand-in is called by its new place (ids only in the trip: names for this visit).
  const names = usePlaceNames(
    patch ? patch.changes.flatMap((c) => (c.op === 'substitute' && c.after?.placeId ? [c.after.placeId] : [])) : [],
  )

  if (!trip || !patch) {
    return (
      <div className="patch-detail">
        <StateCard
          kind="notfound"
          title="이 패치를 찾지 못했어요"
          actions={
            <Link className="tp-btn-primary tp-denim" to="/" replace>
              오늘 일정으로
            </Link>
          }
        >
          <p>이미 풀었거나 지운 여행의 패치예요.</p>
        </StateCard>
      </div>
    )
  }

  const dayIndex = trip.days.findIndex((d) => d.date === patch.date)
  const items = new Map((trip.days[dayIndex]?.items ?? []).map((it) => [it.id, it]))
  const titleOf = (c: PatchChange) => items.get(c.itemId)?.title ?? c.added?.title ?? '조각'
  const changes = byTime(patch.changes)
  const blocked = undoBlock(trip, patch, now.date)
  const savedAt = new Date(patch.savedAt)
  // At the destination's clock, like the day itself (QA 2026-12-07: a Seoul phone stamped 17:32).
  const savedTime = Number.isNaN(savedAt.getTime()) ? null : formatTime(tripNow(trip, savedAt).minutes)

  return (
    <div className="patch-detail">
      <div className="patch-detail__body">
        <section className="patch-detail__hole tp-fabric" aria-label="구멍 요약">
          <img src={holeArt(patch.eventType)} alt="" aria-hidden="true" />
          <span className="patch-detail__meta">
            {trip.city} · DAY {dayIndex + 1} · {formatDate(patch.date)}
            {savedTime && ` · ${savedTime}에 박음질`}
          </span>
          <h1>{patch.chips[0] ?? '구멍 난 날'}</h1>
          {patch.chips.length > 1 && (
            <ul>
              {patch.chips.slice(1).map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          )}
        </section>

        <div className="patch-detail__stats">
          <div>
            <span>고른 패치</span>
            <b>{strategyLabel(patch.strategy)}</b>
          </div>
          <div>
            {/* The day's share, as on today's fabric (lib/kept), not this patch's own rate: the
                same day read 87% there and 88% here (QA 2026-12-07). */}
            <span>그날 남은 계획</span>
            <b>{Math.floor(dayKept(trip, patch.date) * 100)}%</b>
          </div>
        </div>

        <section className="patch-detail__changes tp-fabric" aria-label="바뀐 조각">
          <h2>바뀐 조각 {changes.length}개</h2>
          <ul>
            {changes.map((c) => (
              <li key={c.itemId}>
                <span className="patch-detail__op tp-tagstitch">{OP_LABEL[c.op]}</span>
                <span className="patch-detail__text">
                  <b>{c.op === 'drop' ? <s>{titleOf(c)}</s> : titleOf(c)}</b>
                  <span>{changeLine(c, c.after?.placeId ? names.get(c.after.placeId)?.name : null)}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <p className="patch-detail__note">
          {blocked ?? '실을 풀면 이 조각들이 패치 전 시간으로 돌아가요.'}
        </p>
      </div>

      <div className="patch-detail__bar tp-pinked-top">
        {!blocked && (
          <button
            type="button"
            className="patch-detail__undo"
            onClick={() => {
              unstitch(patch.id)
              goBack(navigate)
            }}
          >
            되돌리기 <span className="tp-sub">실 풀기</span>
          </button>
        )}
        <button type="button" className="tp-btn-primary tp-denim" onClick={() => goBack(navigate)}>
          돌아가기
        </button>
      </div>
    </div>
  )
}
