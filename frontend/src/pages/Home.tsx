import { useEffect } from 'react'
import { Link, useLocation } from 'react-router'
import TabBar from '../layout/TabBar'
import TabLayout from '../layout/TabLayout'
import { StateCard } from '../components/StateCard'
import { pickTrip, tripNow, tripPhase } from '../lib/today'
import { useZones } from '../lib/zones'
import { useAuth } from '../store/auth'
import { useTrip } from '../store/trip'
import Intro from './Intro'
import Main from './Main'

// "/" (decision 2026-11-23): someone who has trips never lands on the intro.
// - a trip is chosen: today's fabric (Main);
// - none chosen but there are trips (a new device, the chosen one deleted): open the one being
//   travelled, else the next one, else the last one (lib/today pickTrip);
// - signed in with no trip at all: Main's empty state ("first trip"), with the tab bar;
// - a guest with no trip: the intro, now with the tab bar too, so it is never a dead end.
// Until the session and the account are read we cannot tell which: the Main frame with
// placeholder blocks, so a signed-in user sees neither the intro nor "no trip yet" flash by.
export default function Home() {
  const { ready, user } = useAuth()
  const { trip, trips, sync, selectTrip } = useTrip()
  useZones() // redraw when a trip's zone arrives
  const today = tripNow(trip).date
  // "오늘" is for a trip being travelled or coming (2026-12-02): one that is over stays here only
  // when the user opened it from the trip list (`picked`); otherwise the next live trip opens.
  const picked = (useLocation().state as { picked?: boolean } | null)?.picked === true
  const live = trips.filter((t) => tripPhase(t, tripNow(t).date) !== 'past')
  const over = !!trip && tripPhase(trip, today) === 'past' && !picked
  const pick = trip && !over ? null : pickTrip(live, today)
  const pickId = pick?.id ?? null
  // Once per picked id: selectTrip is a new function every render.
  useEffect(() => {
    if (pickId) selectTrip(pickId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickId])

  const deciding = (!trip || over) && (!ready || sync.kind === 'loading' || pick !== null)
  if (deciding) {
    return (
      <TabLayout>
        <div className="main-screen" aria-busy="true" aria-label="여행을 불러오고 있어요">
          <div className="main-screen__skeleton main-screen__skeleton--title" />
          <div className="main-screen__skeleton main-screen__skeleton--map" />
          <div className="main-screen__skeleton main-screen__skeleton--row" />
          <div className="main-screen__skeleton main-screen__skeleton--row" />
        </div>
      </TabLayout>
    )
  }
  // Trips, but all of them over: no old day on "오늘"; the record is in the trip list.
  if (trips.length > 0 && live.length === 0 && (!trip || over)) {
    return (
      <TabLayout>
        <div className="main-screen">
          <div className="main-screen__head">
            <h1>오늘의 원단</h1>
          </div>
          <StateCard
            kind="empty"
            title="지금 짜고 있는 여행이 없어요"
            actions={
              <>
                <Link className="tp-btn-primary tp-denim" to="/new">
                  새 여행 등록하기
                </Link>
                <Link className="tp-btn-quiet" to="/trips">
                  지난 여행 보기
                </Link>
              </>
            }
          >
            <p>다녀온 여행은 여행 원단과 패치 모음에 남아 있어요.</p>
          </StateCard>
        </div>
      </TabLayout>
    )
  }
  if (!trip && !user) {
    return (
      <>
        <main className="app-frame__main">
          <Intro />
        </main>
        <TabBar />
      </>
    )
  }
  return (
    <TabLayout>
      <Main />
    </TabLayout>
  )
}
