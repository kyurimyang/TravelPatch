import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { OP_LABEL } from '../components/DiffRow'
import { StateCard } from '../components/StateCard'
import { useFlowTitle } from '../layout/flowTitle'
import { holeArt } from '../lib/holeArt'
import { goBack } from '../lib/nav'
import type { PatchChange, SavedPatch } from '../lib/patches'
import { strategyLabel } from '../lib/strategy'
import { formatDate, formatSlot } from '../lib/time'
import { deviceNow } from '../lib/today'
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

function changeLine(c: PatchChange): string {
  if (c.op === 'drop') return c.before ? `${formatSlot(c.before.start, c.before.end)} · 이날은 뺐어요` : '이날은 뺐어요'
  if (c.op === 'add') return c.after ? `새로 넣었어요 · ${formatSlot(c.after.start, c.after.end)}` : '새로 넣었어요'
  if (c.op === 'substitute') return c.after ? `근처 다른 곳으로 · ${formatSlot(c.after.start, c.after.end)}` : '근처 다른 곳으로'
  if (c.before && c.after) {
    return `${formatSlot(c.before.start, c.before.end)} → ${formatSlot(c.after.start, c.after.end)}`
  }
  return c.after ? formatSlot(c.after.start, c.after.end) : ''
}

export default function PatchDetail() {
  const { id, patchId } = useParams()
  const navigate = useNavigate()
  const { trip: current, trips, selectTrip, unstitch } = useTrip()
  const [now] = useState(deviceNow)
  const trip = trips.find((t) => t.id === id) ?? null
  const patch = trip?.patches.find((p) => p.id === patchId) ?? null
  // "실 풀기" works on the trip being looked at: open this one (from the patch book it may not be).
  useEffect(() => {
    if (trip && current?.id !== trip.id) selectTrip(trip.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trip?.id])
  useFlowTitle('덧댄 패치')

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
  const changes = [...patch.changes].sort(
    (a, b) => (a.after?.start ?? a.before?.start ?? 0) - (b.after?.start ?? b.before?.start ?? 0),
  )
  const blocked = undoBlock(trip, patch, now.date)
  const savedAt = new Date(patch.savedAt)
  const savedTime = Number.isNaN(savedAt.getTime())
    ? null
    : `${String(savedAt.getHours()).padStart(2, '0')}:${String(savedAt.getMinutes()).padStart(2, '0')}`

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
            <span>지킨 계획</span>
            <b>{Math.floor(patch.preservationRate * 100)}%</b>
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
                  <span>{changeLine(c)}</span>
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
            실 풀기
          </button>
        )}
        <button type="button" className="tp-btn-primary tp-denim" onClick={() => goBack(navigate)}>
          돌아가기
        </button>
      </div>
    </div>
  )
}
