import { useState } from 'react'
import { Link } from 'react-router'
import type { PlaceName } from '../api/places'
import { CATEGORY_LABEL } from '../lib/category'
import { josaFor } from '../lib/josa'
import { dayKept } from '../lib/kept'
import { undoPatch, type SavedPatch } from '../lib/patches'
import { itemIcon } from '../lib/placeIcons'
import { mapsUrl, placeLabel, sameName } from '../lib/placeLink'
import { mapTitle } from '../lib/quilt'
import type { Tier } from '../lib/tier'
import { formatTime } from '../lib/time'
import type { Trip, TripDay, TripItem } from '../store/trip'
import './DayPieces.css'

// Only the two tiers worth saying: "좋음" on most rows read as a rating, not a tier (2026-11-25).
const TIER_LABEL: Record<Tier, string | null> = { must: '꼭 갈 곳', nice: null, optional: '빼도 괜찮은 곳' }

type Props = {
  trip: Trip
  day: TripDay
  isToday: boolean
  nextId: string | null
  /** Google names by place id, for this visit only (lib/usePlaceNames). */
  names: Map<string, PlaceName>
}

/** The day after its first `k` patches: the stitched day with the later ones taken off, newest
 *  first (the only order lib/patches undoPatch accepts). k = 0 is the plan as first made. */
function versions(trip: Trip, date: string, patches: SavedPatch[]): TripDay[] {
  const out: TripDay[] = []
  let t = trip
  for (let k = patches.length; k >= 0; k--) {
    out[k] = t.days.find((d) => d.date === date)!
    if (k > 0) t = undoPatch(t, patches[k - 1].id)
  }
  return out
}

// "이날의 조각" (2026-12-02): tabs 원래 계획 / 패치 1 / ... / 지금. 지금 is the day as it stands,
// clean; an earlier tab is that version, with what its patch changed marked. Pieces a version
// leaves out fold away under "뺀 조각 N개".
export function DayPieces({ trip, day, isToday, nextId, names }: Props) {
  const patches = trip.patches.filter((p) => p.date === day.date)
  const n = patches.length
  const [picked, setPicked] = useState<number | null>(null)
  const k = picked == null || picked > n ? n : picked
  const isNow = k === n
  const all = n > 0 ? versions(trip, day.date, patches) : [day]
  const shown = all[k]
  // What the shown tab's own patch did, by piece (nothing on 원래 계획 and 지금).
  const changes = new Map(!isNow && k > 0 ? patches[k - 1].changes.map((c) => [c.itemId, c]) : [])
  const kept = shown.items.filter((it) => !it.dropped)
  const dropped = shown.items.filter((it) => it.dropped)
  const changedNow = n > 0 ? day.items.filter((it) => it.patched).length : 0
  const tabs = n > 0 ? ['원래 계획', ...patches.slice(0, -1).map((_, i) => `패치 ${i + 1}`), '지금'] : []

  function row(it: TripItem) {
    const c = changes.get(it.id)
    const google = it.placeId ? names.get(it.placeId)?.name : undefined
    const swappedHere = c?.op === 'substitute'
    // On an earlier tab a stand-in of that patch says what it became; elsewhere the place as is.
    const oldId = swappedHere ? (c!.before?.placeId ?? null) : null
    const oldName = swappedHere ? ((oldId && names.get(oldId)?.name) || it.placeQuery?.trim() || null) : null
    // A stand-in from an earlier patch is called by its new place (2026-12-02: "틴 성모 성당" with
    // "성 니콜라스 교회" under it read as the old plan); the piece it replaced stays as a note.
    const standIn = !!it.substituted && !it.dropped && !swappedHere
    const title = standIn ? (google ?? '근처 다른 곳') : it.title
    const placeName = it.dropped ? null : swappedHere || standIn ? null : (google ?? placeLabel(it))
    // Only when it adds something to the title above it.
    const place = placeName && !sameName(it.title, placeName) ? placeName : null
    const newName = swappedHere ? (google ?? '근처 다른 곳') : null
    const moved = c && c.before && c.after && c.before.start !== c.after.start ? c.before.start : null
    const map = it.dropped
      ? null
      : it.substituted
        ? c?.after?.placeId || patches.some((p) => p.changes.some((x) => x.itemId === it.id && x.after?.placeId))
          ? mapsUrl({ title: google ?? '근처 다른 곳', placeQuery: null, placeId: it.placeId })
          : null
        : mapsUrl({ ...it, placeQuery: google ?? it.placeQuery })
    const isNext = isNow && it.id === nextId
    return (
      <li key={it.id} className={c ? 'day-pieces__row day-pieces__row--changed' : 'day-pieces__row'}>
        <span className={isNext ? 'day-pieces__time day-pieces__time--next' : 'day-pieces__time'}>
          {it.start != null ? formatTime(it.start) : '--:--'}
          {moved != null && (
            <s className="day-pieces__was">
              <span className="sr-only">원래 </span>
              {formatTime(moved)}
            </s>
          )}
        </span>
        <img src={itemIcon(it)} alt="" aria-hidden="true" />
        <span className="day-pieces__text">
          {/* The bracketed alias ("(Old Town Square)") made titles three or four lines long; the
              whole title stays on hover and for screen readers. */}
          <b title={title}>{it.dropped ? <s>{mapTitle(it.title)}</s> : mapTitle(title)}</b>
          <span className="day-pieces__meta">
            {place && <span className="day-pieces__place">{place}</span>}
            {standIn && <span className="day-pieces__place day-pieces__place--was">{it.title} 대신</span>}
            {newName && (
              <span className="day-pieces__swap">
                {newName}
                {josaFor(newName, '으로/로')} 바꿨어요
              </span>
            )}
            {it.dropped
              ? '이날은 뺐어요'
              : [CATEGORY_LABEL[it.category], TIER_LABEL[it.tier]].filter(Boolean).join(' · ')}
          </span>
          {swappedHere && (
            <span className="day-pieces__from">
              원래 <s>{oldName ?? '가려던 곳'}</s>
            </span>
          )}
        </span>
        {map && (
          <a
            className="day-pieces__map"
            href={map}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${newName ?? place ?? it.title} Google 지도에서 열기`}
          >
            <svg aria-hidden="true" viewBox="0 0 16 16" width="18" height="18">
              <path d="M8 15s5-4.6 5-8.5A5 5 0 0 0 3 6.5C3 10.4 8 15 8 15Z" />
              <circle cx="8" cy="6.5" r="1.8" />
            </svg>
          </a>
        )}
      </li>
    )
  }

  return (
    <section className="day-pieces tp-fabric" aria-label="조각 목록">
      <h2>{isToday ? '오늘의 조각' : '이날의 조각'}</h2>

      {n > 0 && (
        <>
          {/* Scrolls sideways once the tabs no longer fit (more than a few patches). */}
          <div className="day-pieces__tabs" role="tablist" aria-label="일정 버전">
            {tabs.map((label, i) => (
              <button
                key={label}
                type="button"
                role="tab"
                aria-selected={i === k}
                onClick={() => setPicked(i === n ? null : i)}
              >
                {label}
              </button>
            ))}
          </div>
          {isNow ? (
            <p className="day-pieces__summary">
              {/* Against the day as first planned, not the last patch's own rate (lib/kept.ts). */}
              패치 {n}개 · {changedNow}곳 바뀜 · 원래 계획의 {Math.floor(dayKept(trip, day.date) * 100)}% 남음
            </p>
          ) : (
            <p className="day-pieces__past" role="status">
              <span>
                {k === 0 ? '패치 전 원래 계획이에요.' : `패치 ${k} · ${patches[k - 1].chips[0] ?? '구멍 난 날'}`}
              </span>
              <button type="button" onClick={() => setPicked(null)}>
                지금 일정 보기
              </button>
            </p>
          )}
        </>
      )}

      <ul className="day-pieces__list">{kept.map(row)}</ul>

      {dropped.length > 0 && (
        <details className="day-pieces__dropped">
          <summary>뺀 조각 {dropped.length}개</summary>
          <ul className="day-pieces__list">{dropped.map(row)}</ul>
        </details>
      )}

      {!isNow && k > 0 && (
        <Link className="day-pieces__detail" to={`/trips/${trip.id}/patches/${patches[k - 1].id}`}>
          이 패치 자세히 보기
        </Link>
      )}
      {isNow && n > 0 && (
        <Link className="day-pieces__detail" to={`/trips/${trip.id}/patches/${patches[n - 1].id}`}>
          마지막 패치 자세히 보기 · 실 풀기
        </Link>
      )}
    </section>
  )
}
