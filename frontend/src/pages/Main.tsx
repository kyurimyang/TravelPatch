import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { HoleAlert, isLate } from '../components/HoleAlert'
import { CATEGORY_LABEL } from '../lib/category'
import { itemIcon } from '../lib/placeIcons'
import { formatDate, formatTime, tripLength } from '../lib/time'
import { needsCheck, nextItem, tripNow } from '../lib/today'
import { useZones } from '../lib/zones'
import { MAX_STOPS, QUILT_WIDTH, bridges, mapTitle, quiltLayout } from '../lib/quilt'
import { usePlaceNames } from '../lib/usePlaceNames'
import { clearRegistered, justRegistered } from '../lib/justRegistered'
import { useTrip } from '../store/trip'
import { DayPieces } from '../components/DayPieces'
import { StateCard } from '../components/StateCard'
import './Main.css'


/** "40분" / "1시간 20분" */
function span(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return h > 0 ? (m > 0 ? `${h}시간 ${m}분` : `${h}시간`) : `${m}분`
}

export default function Main() {
  const { trip } = useTrip()
  useZones() // the day's place names bring the trip's zone: redraw with the destination's clock
  const now = tripNow(trip)
  // Once, right after registering (lib/justRegistered): what to do next on the trip.
  const [registered, setRegistered] = useState(justRegistered)
  useEffect(() => clearRegistered(), [])
  const todayIndex = trip ? trip.days.findIndex((d) => d.date === now.date) : -1
  const [dayIndex, setDayIndex] = useState(Math.max(0, todayIndex))
  // The quilt already shows the day; the list (and its patch history) folds out on demand, so
  // the day is not shown twice (2026-12-11).
  const [listOpen, setListOpen] = useState(false)
  // Google names the day cannot do without (2026-12-02: the trip keeps ids only, terms): the
  // hotel, the stand-ins (no title of the user's for them) and the places patches replaced.
  // Not every piece any more (2026-12-07): each name is one Place Details call, and the
  // project's daily cap ran out in a day of QA, after which "패치 찾아보기" failed too. A
  // piece the user named shows their own words, which is what the name mostly repeated.
  const shownDate = trip?.days[dayIndex]?.date
  const names = usePlaceNames(
    trip && shownDate
      ? [
          ...(trip.hotel?.placeId ? [trip.hotel.placeId] : []),
          ...trip.days[dayIndex].items.flatMap((it) => (it.placeId && !it.dropped && it.substituted ? [it.placeId] : [])),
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
  /** A piece's name on the quilt and the next-piece card: a stand-in by its new place's name. */
  const nameOf = (it: (typeof day.items)[number]) =>
    it.substituted && !it.dropped ? ((it.placeId && names.get(it.placeId)?.name) || it.title) : it.title
  const isToday = dayIndex === todayIndex
  const next = nextItem(day, isToday, now.minutes)
  // The hole alert carries its own "수선하기": the pinned button would be a second door to the
  // same screen (QA 2026-12-07), so it steps aside while the alert is up.
  const holeShown = isToday && isLate(next, now.minutes)
  // nextItem gives the first piece not finished: it may already be under way.
  const running = isToday && !!next && next.start! <= now.minutes
  // Up to MAX_STOPS pieces of the day on the quilt; its cut and cloth change every day (lib/quilt).
  const dayStops = day.items.filter((it) => !it.dropped)
  const stops = dayStops.slice(0, MAX_STOPS)
  const offMap = dayStops.length - stops.length
  const { pieces, height: mapHeight } = quiltLayout(stops.length, `${trip.id}:${day.date}`)
  const dayNeeds = needsCheck({ days: [day] }, now.date)
  // The day already ends after the back-at-hotel time (2026-12-02): say it here, before any hole,
  // or a patch "fixes" the whole day for it. Not on a departure day: the flight sets that end.
  const departureDay = !!trip.departure && day.date === trip.endDate
  const lateEnd =
    !departureDay && day.date >= now.date
      ? Math.max(-1, ...day.items.filter((it) => !it.dropped).map((it) => it.end ?? it.start ?? -1))
      : -1
  const pastDeadline = lateEnd > trip.endDeadline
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

      {registered && (
        <section className="main-screen__done tp-fabric" role="status">
          <b>여행 등록을 마쳤어요</b>
          <p>여행 중에 늦어지거나 비가 오거나 문을 닫았으면 아래 ‘일정에 구멍이 났어요’를 눌러 주세요. 바꿀 곳만 골라 고쳐 드려요.</p>
          <button type="button" className="tp-btn-quiet" onClick={() => setRegistered(false)}>
            알겠어요
          </button>
        </section>
      )}

      {holeShown && (
        <HoleAlert
          dayIndex={dayIndex}
          next={next}
          following={day.items.filter((it) => !it.dropped && it.start != null && it.start > next.start!).length}
          now={now.minutes}
        />
      )}

      {/* Settling places/times can wait past registration (Confirm, 2026-11-23). Only the day on
          screen is counted: that is the day a patch would be asked for (2026-12-02). */}
      {pastDeadline && (
        <Link className="main-screen__todo tp-fabric" to={`/trips/${trip.id}/edit`} state={{ dayIndex }}>
          <span>
            일정이 {formatTime(lateEnd)}에 끝나는데 숙소로 돌아올 시각이 {formatTime(trip.endDeadline)}이에요
          </span>
          <b>시각 고치기</b>
        </Link>
      )}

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
                  {it.start != null && (
                    <b data-next={it.id === next?.id ? 'true' : undefined}>
                      {formatTime(it.start)}
                      {it.id === next?.id && <span className="sr-only"> 다음 일정</span>}
                    </b>
                  )}
                </span>
                <span className="main-screen__label-name" title={it.title}>
                  {mapTitle(nameOf(it))}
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
              {running ? '지금 일정' : isToday ? '다음 일정' : '이날 첫 일정'} · <b>{formatTime(next.start!)}</b>
            </span>
            <strong>{nameOf(next)}</strong>
            {/* What the list below does not say: how long until it starts. */}
            <span>
              {isToday
                ? next.start! > now.minutes
                  ? `${span(next.start! - now.minutes)} 뒤 시작`
                  : next.end != null
                    ? `${formatTime(next.end)}까지예요`
                    : '지금 하고 있어요'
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
            <span>{(trip.hotel && names.get(trip.hotel.placeId)?.name) || trip.hotel?.title || '숙소'}로 돌아갈 시간은 {formatTime(trip.endDeadline)}까지예요.</span>
          </div>
        </section>
      )}

      <button
        type="button"
        className="main-screen__list-toggle"
        aria-expanded={listOpen}
        onClick={() => setListOpen((o) => !o)}
      >
        {listOpen ? '목록 접기' : trip.patches.some((p) => p.date === day.date) ? '목록·패치 기록 보기' : '목록으로 보기'}
        {!listOpen && offMap > 0 && ` · ${offMap}곳 더`}
        <span aria-hidden="true">{listOpen ? '▴' : '▾'}</span>
      </button>

      {listOpen && (
        <DayPieces key={day.date} trip={trip} day={day} isToday={isToday} nextId={next?.id ?? null} names={names} />
      )}

      {/* Before the pinned button, so it is never under it. */}
      <Link className="main-screen__guide" to="/guide">
        이용법 보기
      </Link>

      {/* Pinned above the tab bar (2026-12-02): the one thing to reach mid-trip without scrolling
          past the quilt and the list. A day ahead mends a hole known in advance (stitching saves it); a day gone by is
          the record of the trip, nothing to mend. */}
      {dayPhase !== 'past' && !holeShown && (
        <div className="main-screen__cta tp-pinked-top">
          <Link className="tp-btn-primary tp-denim" to="/recover" state={{ dayIndex }}>
            {dayPhase === 'today' ? '일정에 구멍이 났어요' : '구멍 미리 덧대기'}
          </Link>
          {/* One short line at most: with the tab bar the pinned block took a quarter of the
              phone (QA 2026-12-07). The day ahead still says what pre-mending is for. */}
          {dayPhase !== 'today' && <p>예약 변경처럼 미리 아는 구멍을 덧대 둬요.</p>}
        </div>
      )}

    </div>
  )
}
