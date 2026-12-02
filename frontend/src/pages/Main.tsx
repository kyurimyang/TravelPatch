import { useState } from 'react'
import { Link } from 'react-router'
import { HoleAlert, isLate } from '../components/HoleAlert'
import { CATEGORY_LABEL } from '../lib/category'
import { itemIcon } from '../lib/placeIcons'
import { mapsUrl, placeLabel } from '../lib/placeLink'
import type { Tier } from '../lib/tier'
import { josaFor } from '../lib/josa'
import { formatDate, formatTime, tripLength } from '../lib/time'
import { deviceNow, needsCheck, nextItem } from '../lib/today'
import { QUILT_WIDTH, bridges, mapTitle, quiltLayout } from '../lib/quilt'
import { dayKept } from '../lib/kept'
import { usePlaceNames } from '../lib/usePlaceNames'
import { useTrip } from '../store/trip'
import { StateCard } from '../components/StateCard'
import './Main.css'


// Only the two tiers worth saying: "좋음" on most rows read as a rating, not a tier (2026-11-25).
const TIER_LABEL: Record<Tier, string | null> = { must: '꼭 갈 곳', nice: null, optional: '빼도 괜찮은 곳' }

/** "40분" / "1시간 20분" */
function span(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h > 0 ? (m > 0 ? `${h}시간 ${m}분` : `${h}시간`) : `${m}분`
}

export default function Main() {
  const { trip } = useTrip()
  const [now] = useState(deviceNow)
  const todayIndex = trip ? trip.days.findIndex((d) => d.date === now.date) : -1
  const [dayIndex, setDayIndex] = useState(Math.max(0, todayIndex))
  // Google names of the day's places and of the places its patches replaced (2026-12-02): the
  // trip keeps ids only (terms), so the names are asked for while the day is on screen.
  const shownDate = trip?.days[dayIndex]?.date
  const names = usePlaceNames(
    trip && shownDate
      ? [
          ...trip.days[dayIndex].items.flatMap((it) => (it.placeId && !it.dropped ? [it.placeId] : [])),
          ...trip.patches
            .filter((p) => p.date === shownDate)
            .flatMap((p) => p.changes.flatMap((c) => (c.op === 'substitute' && c.before?.placeId ? [c.before.placeId] : []))),
        ]
      : [],
  )

  if (!trip || trip.days.length === 0) {
    return (
      <div className="main-screen">
        <div className="main-screen__head">
          <h1>오늘의 원단</h1>
        </div>
        <StateCard
          kind="empty"
          title="아직 재단한 여행이 없어요"
          actions={
            <Link className="tp-btn-primary tp-denim" to="/new">
              여행 일정 등록하기
            </Link>
          }
        >
          <p>짜 둔 일정을 붙여넣으면 하루하루를 원단으로 정리해 드려요.</p>
        </StateCard>
        <Link className="main-screen__guide" to="/guide">
          이용법 보기
        </Link>
      </div>
    )
  }

  const day = trip.days[dayIndex]
  const isToday = dayIndex === todayIndex
  const next = nextItem(day, isToday, now.minutes)
  // Up to 6 pieces of the day on the quilt; its cut and cloth change every day (lib/quilt).
  const stops = day.items.filter((it) => !it.dropped).slice(0, 6)
  const { pieces, height: mapHeight } = quiltLayout(stops.length, `${trip.id}:${day.date}`)
  const dayPatches = trip.patches.filter((p) => p.date === day.date)
  /** The start first planned for a piece a patch moved (the oldest patch's "before"), or null
   *  when it starts as planned. */
  /** A piece a patch moved to a nearby place, with that place's id kept (2026-12-02). Older
   *  patches kept no id: their piece still points at the closed place, so no map for it. */
  const newPlace = (it: (typeof day.items)[number]) =>
    !!it.substituted &&
    dayPatches.some((p) => p.changes.some((c) => c.itemId === it.id && c.op === 'substitute' && c.after?.placeId))
  /** The place a stand-in replaced: its id, kept in the first substitute change's "before". */
  const replacedPlace = (it: (typeof day.items)[number]): string | null => {
    for (const p of dayPatches) {
      const c = p.changes.find((x) => x.itemId === it.id && x.op === 'substitute' && x.before?.placeId)
      if (c) return c.before!.placeId ?? null
    }
    return null
  }
  const plannedStart = (it: (typeof day.items)[number]): number | null => {
    if (!it.patched || it.start == null) return null
    for (const p of dayPatches) {
      const c = p.changes.find((x) => x.itemId === it.id && x.before)
      if (c) return c.before!.start !== it.start ? c.before!.start : null
    }
    return null
  }
  const dayNeeds = needsCheck({ days: [day] }, now.date)
  const dayPhase = isToday ? 'today' : now.date < day.date ? 'upcoming' : 'past'
  const status = (i: number) =>
    i === todayIndex ? '오늘' : now.date < trip.days[i].date ? '다가오는 날' : '지난 날'

  return (
    <div className="main-screen">
      <div className="main-screen__head">
        <div className="main-screen__trip-row">
          <span className="main-screen__trip">
            {trip.city} {tripLength(trip.startDate, trip.endDate)}
          </span>
          {/* A trip that is over is a record: nothing left to change (lib/tripEdit). */}
          {trip.endDate >= now.date && (
            <Link className="main-screen__edit" to={`/trips/${trip.id}/edit`} state={{ dayIndex }}>
              여행 고치기
            </Link>
          )}
        </div>
        <div className="main-screen__date">
          {formatDate(day.date)} · DAY {dayIndex + 1} / {trip.days.length}
        </div>
        <h1>{isToday ? '오늘의 원단' : `DAY ${dayIndex + 1}의 원단`}</h1>
      </div>

      {isToday && isLate(next, now.minutes) && (
        <HoleAlert
          dayIndex={dayIndex}
          next={next}
          following={day.items.filter((it) => !it.dropped && it.start != null && it.start > next.start!).length}
          now={now.minutes}
        />
      )}

      {/* Settling places/times can wait past registration (Confirm, 2026-11-23). Only the day on
          screen is counted: that is the day a patch would be asked for (2026-12-02). */}
      {dayNeeds > 0 && (
        <Link className="main-screen__todo tp-fabric" to={`/trips/${trip.id}/edit`} state={{ dayIndex }}>
          <span>
            {isToday ? '오늘' : `DAY ${dayIndex + 1}`} 확인 안 한 조각 {dayNeeds}개
          </span>
          <b>일정 확인하기</b>
        </Link>
      )}

      <nav className="main-screen__days" aria-label="여행 날짜">
        {trip.days.map((d, i) => (
          <button
            key={d.date}
            type="button"
            className="tp-tagstitch"
            aria-current={i === dayIndex ? 'true' : undefined}
            onClick={() => setDayIndex(i)}
          >
            DAY {i + 1}
            <span>{status(i)}</span>
          </button>
        ))}
      </nav>

      {/* Decorative fabric "map": positions are NOT real locations (real map = Leaflet later).
          A quilt of the day's pieces: cut and cloth change every day (lib/quilt). Consecutive stops
          are joined by a few stitches across the seam they share, never a line over the pieces
          (that covered the labels, 2026-11-24). */}
      <section className="main-screen__map" style={{ height: mapHeight }} aria-label="원단 지도">
        {pieces.map((p, pi) => {
          const it = p.stop === null ? null : stops[p.stop]
          const place = {
            left: `${p.box.left}%`,
            top: `${p.box.top}%`,
            width: `${p.box.width}%`,
            height: `${p.box.height}%`,
          }
          const cloth = (
            <i style={{ background: `var(--tp-${p.fabric})`, transform: `rotate(${p.tilt}deg)` }} aria-hidden="true" />
          )
          if (!it) {
            return (
              <div key={`scrap-${pi}`} className="main-screen__swatch main-screen__swatch--scrap" style={place}>
                {cloth}
              </div>
            )
          }
          return (
            <div
              key={it.id}
              className="main-screen__swatch"
              data-next={it.id === next?.id ? 'true' : undefined}
              style={place}
            >
              {cloth}
              <span className="main-screen__label">
                <span className="main-screen__label-top">
                  <img src={itemIcon(it)} alt="" aria-hidden="true" />
                  {it.start != null && (
                    <b data-next={it.id === next?.id ? 'true' : undefined}>
                      {formatTime(it.start)}
                      {it.id === next?.id && <span className="sr-only"> 다음 일정</span>}
                    </b>
                  )}
                </span>
                <span className="main-screen__label-name" title={it.title}>
                  {mapTitle(it.title)}
                </span>
              </span>
            </div>
          )
        })}
        <svg className="main-screen__seams" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {bridges(pieces).map((s, si) => {
            // One thread from this piece's running stitch (6px inside its edge) across the seam
            // into the next piece's, so the stitching reads as one line through the day.
            const rx = (6 / QUILT_WIDTH) * 100
            const ry = (6 / mapHeight) * 100
            return s.across === 'x' ? (
              <line key={si} x1={s.x1 - rx} x2={s.x2 + rx} y1={s.y1} y2={s.y2} />
            ) : (
              <line key={si} x1={s.x1} x2={s.x2} y1={s.y1 - ry} y2={s.y2 + ry} />
            )
          })}
        </svg>
      </section>

      {next ? (
        <section className="main-screen__next tp-fabric" aria-label="다음 일정">
          <img src={itemIcon(next)} alt="" aria-hidden="true" />
          <div>
            <span>
              {isToday ? '다음 일정' : '이날 첫 일정'} · <b>{formatTime(next.start!)}</b>
            </span>
            <strong>{next.title}</strong>
            {/* What the list below does not say: how long until it starts. */}
            <span>
              {isToday
                ? next.start! > now.minutes
                  ? `${span(next.start! - now.minutes)} 뒤 시작`
                  : '지금 하고 있을 시간이에요'
                : CATEGORY_LABEL[next.category]}
              {next.reservationTime != null && ' · 예약'}
              {next.tier === 'must' && ' · 꼭 갈 곳'}
            </span>
          </div>
        </section>
      ) : (
        <section className="main-screen__next tp-fabric" aria-label="다음 일정">
          <div>
            <strong>오늘 일정을 모두 마쳤어요</strong>
            <span>{trip.hotel?.title ?? '숙소'}로 돌아갈 시간은 {formatTime(trip.endDeadline)}까지예요.</span>
          </div>
        </section>
      )}

      <section className="main-screen__pieces tp-fabric" aria-label="조각 목록">
        <h2>{isToday ? '오늘의 조각' : '이날의 조각'}</h2>
        {dayPatches.length > 0 && (
          <div className="main-screen__patched">
            <p>
              {/* Against the day as first planned, not the last patch's own rate (lib/kept.ts). */}
              덧댄 패치 {dayPatches.length}개 · 이날 원래 계획의 {Math.floor(dayKept(trip, day.date) * 100)}%가 남아 있어요
            </p>
            {/* Each patch opens again: what changed, and "실 풀기" (pages/PatchDetail, 2026-12-02). */}
            <ul>
              {dayPatches.map((p, pi) => (
                <li key={p.id}>
                  <Link to={`/trips/${trip.id}/patches/${p.id}`}>
                    <span>
                      패치 {pi + 1} · {p.chips[0] ?? '구멍 난 날'}
                    </span>
                    <b>보기</b>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        <ul>
          {day.items.map((it) => {
            const isNext = it.id === next?.id
            const planned = it.dropped ? null : plannedStart(it)
            // Where the piece is: Google's name while on screen, else the user's own words.
            const swapped = !!it.substituted && !it.dropped
            const google = it.placeId ? names.get(it.placeId)?.name : undefined
            const place = it.dropped ? null : swapped ? null : (google ?? placeLabel(it))
            // A stand-in: the new place (when its id was kept) and the one it replaced.
            const newName = swapped && newPlace(it) ? (google ?? '근처 다른 곳') : swapped ? '근처 다른 곳' : null
            const oldId = swapped ? replacedPlace(it) : null
            const oldName = swapped ? ((oldId && names.get(oldId)?.name) || it.placeQuery?.trim() || null) : null
            const map = it.dropped
              ? null
              : swapped
                ? newPlace(it)
                  ? mapsUrl({ title: newName ?? '근처 다른 곳', placeQuery: null, placeId: it.placeId })
                  : null
                : mapsUrl({ ...it, placeQuery: google ?? it.placeQuery })
            return (
              <li key={it.id} className={it.dropped ? 'main-screen__piece--dropped' : undefined}>
                <span className={isNext ? 'main-screen__time main-screen__time--next' : 'main-screen__time'}>
                  {it.start != null ? formatTime(it.start) : '--:--'}
                  {/* A patched piece shows the time first planned, struck through (2026-12-02):
                      what changed, not the word "패치". "다음" is gone too: the bold time and the
                      next-piece card above already say it. */}
                  {planned != null && (
                    <s className="main-screen__was">
                      <span className="sr-only">원래 </span>
                      {formatTime(planned)}
                    </s>
                  )}
                </span>
                <img src={itemIcon(it)} alt="" aria-hidden="true" />
                <span className="main-screen__piece-text">
                  <b>{it.dropped ? <s>{it.title}</s> : it.title}</b>
                  {/* One quiet line under the title: where (when it says more than the title), then
                      what kind. The map is its own button at the row's end, not more text here. */}
                  <span className="main-screen__meta">
                    {place && <span className="main-screen__place">{place}</span>}
                    {newName && <span className="main-screen__swap">{newName}
                        {josaFor(newName, '으로/로')} 바꿨어요</span>}
                    {it.dropped
                      ? '패치로 뺐어요'
                      : [CATEGORY_LABEL[it.category], TIER_LABEL[it.tier]].filter(Boolean).join(' · ')}
                  </span>
                  {/* What the patch replaced, so the change is read without opening the patch. */}
                  {swapped && (
                    <span className="main-screen__from">
                      원래 <s>{oldName ?? '가려던 곳'}</s>
                    </span>
                  )}
                </span>
                {map && (
                  <a
                    className="main-screen__map-btn"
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
          })}
        </ul>
      </section>

      {/* Before the pinned button, so it is never under it. */}
      <Link className="main-screen__guide" to="/guide">
        이용법 보기
      </Link>

      {/* Pinned above the tab bar (2026-12-02): the one thing to reach mid-trip without scrolling
          past the quilt and the list. A day ahead mends a hole known in advance (stitching saves it); a day gone by is
          the record of the trip, nothing to mend. */}
      {dayPhase !== 'past' && (
        <div className="main-screen__cta tp-pinked-top">
          <Link className="tp-btn-primary tp-denim" to="/recover" state={{ dayIndex }}>
            {dayPhase === 'today' ? '일정에 구멍이 났어요' : '구멍 미리 덧대기'}
          </Link>
          <p>
            {dayPhase === 'today'
              ? '구멍 난 일정은 직접 알려 주세요.'
              : '예약 변경처럼 미리 안 구멍을 덧대 둬요. 박음질하면 일정에 반영돼요.'}
          </p>
        </div>
      )}

    </div>
  )
}
