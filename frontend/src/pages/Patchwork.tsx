import closedArt from '../assets/patches/hole-closed.svg'
import lateArt from '../assets/patches/hole-late.svg'
import rainArt from '../assets/patches/hole-rain.svg'
import tiredArt from '../assets/patches/hole-tired.svg'
import mendArt from '../assets/patches/patch-mend.svg'
import parkArt from '../assets/patches/place-park.svg'
import monumentArt from '../assets/patches/place-monument.svg'
import souvenirArt from '../assets/patches/place-souvenir.svg'
import { mapTitle } from '../lib/quilt'
import { useState } from 'react'
import { PatchTabs } from '../components/PatchTabs'
import { CATEGORY_LABEL, categoryIcon } from '../lib/category'
import { tripKept } from '../lib/kept'
import { tripLength } from '../lib/time'
import { deviceNow, tripNow, tripPhase } from '../lib/today'
import { usePlaceNames } from '../lib/usePlaceNames'
import { useTrip, type Category, type Trip, type TripItem } from '../store/trip'
import { StateCard } from '../components/StateCard'
import './Patchwork.css'

// Light fabrics only: the quilt frame is indigo, so a dark weave would vanish into it.
const FABRICS = ['check', 'stripe', 'dot', 'plaid', 'butterfloral', 'hempweave', 'redfloral'] as const

type Badge = { id: string; name: string; hint: string; goal: string; got: (trips: Trip[], today: string) => boolean }
// Each badge its own patch (QA 2026-12-07: eight identical red circles told nothing apart).
const BADGE_ART: Record<string, string> = {
  first: mendArt,
  survive: lateArt,
  umbrella: rainArt,
  swap: closedArt,
  rest: tiredArt,
  stay: parkArt,
  perfect: monumentArt,
  quilt: souvenirArt,
}
const allPatches = (trips: Trip[]) => trips.flatMap((t) => t.patches)
const BADGES: Badge[] = [
  { id: 'first', goal: '처음 구멍을 기우면 받아요', name: '첫 패치', hint: '처음으로 구멍을 기웠어요', got: (ts) => allPatches(ts).length > 0 },
  { id: 'survive', goal: '늦어진 하루를 살려 내면 받아요', name: '생존 패치', hint: '늦어진 하루를 살려 냈어요', got: (ts) => allPatches(ts).some((p) => p.eventType === 'DELAY') },
  { id: 'umbrella', goal: '비 오는 날을 기우면 받아요', name: '우산 패치', hint: '비 오는 날을 기웠어요', got: (ts) => allPatches(ts).some((p) => p.eventType === 'WEATHER') },
  { id: 'swap', goal: '닫힌 곳 대신 근처로 가면 받아요', name: '대체 패치', hint: '닫힌 곳 대신 근처로 갔어요', got: (ts) => allPatches(ts).some((p) => p.changes.some((c) => c.op === 'substitute')) },
  { id: 'rest', goal: '지친 날을 느슨하게 기우면 받아요', name: '쉼표 패치', hint: '지친 날을 느슨하게 기웠어요', got: (ts) => allPatches(ts).some((p) => p.eventType === 'FATIGUE' && p.changes.some((c) => c.op === 'shrink' || c.op === 'drop')) },
  { id: 'stay', goal: '좋은 곳에 더 머무르면 받아요', name: '연장 패치', hint: '좋은 곳에 더 머물렀어요', got: (ts) => allPatches(ts).some((p) => p.eventType === 'EXTEND') },
  { id: 'perfect', goal: '원래 계획의 95% 이상을 지키면 받아요', name: '감쪽 패치', hint: '원래 계획의 95% 이상을 지켰어요', got: (ts) => allPatches(ts).some((p) => p.preservationRate >= 0.95) },
  { id: 'quilt', goal: '패치 덧댄 여행을 끝까지 마치면 받아요', name: '패치워크 완성', hint: '패치를 덧댄 여행을 끝까지 마쳤어요', got: (ts, today) => ts.some((t) => t.patches.length > 0 && tripPhase(t, today) === 'past') },
]
const BOOK: Category[] = ['sightseeing', 'meal', 'cafe', 'shopping', 'transport', 'other']


export default function Patchwork() {
  const { trips } = useTrip()
  const [now] = useState(deviceNow)
  const withPatches = trips.filter((t) => t.patches.length > 0)
  const finished = withPatches.filter((t) => tripPhase(t, tripNow(t).date) === 'past')
  const weaving = withPatches.filter((t) => tripPhase(t, tripNow(t).date) !== 'past')
  // Place book: a category counts once a piece of it was on a day that has come (not dropped).
  const collected = new Set(
    trips.flatMap((t) => t.days.filter((d) => d.date <= now.date).flatMap((d) => d.items.filter((it) => !it.dropped).map((it) => it.category))),
  )

  // Stand-ins by their new place's name, as on the home quilt (QA 2026-12-04: "국제시장 · 패치"
  // here, "부평깡통시장" there). Names are fetched per visit (ids only are kept: Google terms);
  // one call takes at most 20 ids (POST /places/names).
  const shown = (t: Trip) => t.days.flatMap((d) => d.items).slice(0, 9)
  const names = usePlaceNames(
    withPatches
      .flatMap((t) => shown(t).flatMap((it) => (it.substituted && !it.dropped && it.placeId ? [it.placeId] : [])))
      .slice(0, 20),
  )
  const nameOf = (it: TripItem) =>
    it.substituted && !it.dropped ? ((it.placeId && names.get(it.placeId)?.name) || it.title) : it.title

  function quilt(t: Trip) {
    const items = shown(t)
    return (
      <div className="patchwork__quilt" aria-hidden="true">
        {items.map((it, i) => (
          <div
            key={it.id}
            className={`patchwork__swatch${it.patched ? ' patchwork__swatch--patched' : ''}${it.dropped ? ' patchwork__swatch--dropped' : ''}`}
            style={{ background: `var(--tp-${FABRICS[i % FABRICS.length]})` }}
          >
            {/* Two lines and the short title: "프라하 숙소 …" / "1435 Broad…" said nothing (QA
                2026-12-07). "패치" is its own tag, not text eating the name. */}
            {it.patched && !it.dropped && <em className="patchwork__swatch-tag">패치</em>}
            <span title={nameOf(it)}>{mapTitle(nameOf(it))}</span>
          </div>
        ))}
      </div>
    )
  }

  function tripCard(t: Trip, done: boolean) {
    return (
      <article key={t.id} className={`patchwork__trip tp-fabric${done ? '' : ' patchwork__trip--weaving'}`}>
        <header>
          <b>
            {t.city} {tripLength(t.startDate, t.endDate)}
          </b>
          <span>{done ? '완성' : '짜는 중 · 여행이 끝나면 완성돼요'}</span>
        </header>
        {quilt(t)}
        <div className="patchwork__stats">
          <div>
            <span>여행에서 지킨 계획</span>
            {/* Against the original plan, days reached so far (lib/kept.ts). */}
            <b>{Math.floor(tripKept(t, now.date) * 100)}%</b>
          </div>
          <div>
            <span>덧댄 패치</span>
            <b>{t.patches.length}개</b>
          </div>
        </div>
        {/* One tab a patch, what it changed under it; "자세히 보기" opens it (pages/PatchDetail). */}
        <PatchTabs trip={t} />
      </article>
    )
  }

  const badgeCount = BADGES.filter((b) => b.got(trips, now.date)).length

  return (
    <section className="patchwork">
      <div className="patchwork__head">
        <h1>패치 모음</h1>
        <p>여행이 끝나면 원래 계획과 덧댄 패치가 한 장의 패치워크로 남아요.</p>
      </div>

      {withPatches.length === 0 && (
        <StateCard kind="empty" title="아직 덧댄 패치가 없어요">
          <p>여행 중에 일정에 구멍이 나면 ‘일정에 구멍이 났어요’를 눌러 일정을 고쳐 보세요.</p>
        </StateCard>
      )}
      {finished.map((t) => tripCard(t, true))}
      {weaving.map((t) => tripCard(t, false))}

      <section className="patchwork__badges" aria-label="배지 컬렉션">
        <h2>
          배지 컬렉션 <span>{badgeCount} / {BADGES.length}</span>
        </h2>
        <ul>
          {BADGES.map((b) => {
            const got = b.got(trips, now.date)
            return (
              <li key={b.id} className={got ? 'patchwork__badge' : 'patchwork__badge patchwork__badge--locked'} title={b.hint}>
                <img className="patchwork__badge-mark" src={BADGE_ART[b.id]} alt="" aria-hidden="true" />
                {/* Locked badges still say what they are and how to get them: something to
                    collect, not six "아직 없어요" (2026-11-25). */}
                <b>{b.name}</b>
                <span>{got ? b.hint : b.goal}</span>
              </li>
            )
          })}
        </ul>
      </section>

      <section className="patchwork__book" aria-label="장소 패치 도감">
        <h2>
          장소 패치 도감 <span>{BOOK.filter((c) => collected.has(c)).length} / {BOOK.length}</span>
        </h2>
        <ul>
          {BOOK.map((c) => (
            <li key={c} className={collected.has(c) ? undefined : 'patchwork__book--locked'}>
              <img src={categoryIcon(c)} alt="" aria-hidden="true" />
              <span>{CATEGORY_LABEL[c]}</span>
            </li>
          ))}
        </ul>
      </section>
    </section>
  )
}
