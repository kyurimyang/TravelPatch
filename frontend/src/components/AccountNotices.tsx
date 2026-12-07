import { useState } from 'react'
import { withJosa } from '../lib/josa'
import { useTrip } from '../store/trip'
import './AccountNotices.css'

// Questions the account needs answered. Without these the trips looked lost: the store held them,
// no screen asked about them.
// - AccountNotices (every screen, on top): a trip changed or deleted on another device while this
//   one had unsaved changes. It blocks saving, so it may interrupt.
// - GuestMoveNotice (home and trip list only, under the header): trips made here before signing
//   in. Not urgent (QA 2026-12-07: above the logo on every screen, a fifth of the phone), so it
//   waits on the screens about trips and can be put off for this visit with "나중에".
export function AccountNotices() {
  const { trips, conflict, resolveConflict } = useTrip()
  const [busy, setBusy] = useState(false)

  if (conflict) {
    const city = trips.find((t) => t.id === conflict.tripId)?.city
    const name = city ? `${city} 여행` : '이 여행'
    const gone = conflict.reason === 'gone'
    async function choose(choice: 'theirs' | 'mine') {
      setBusy(true)
      await resolveConflict(choice)
      setBusy(false)
    }
    return (
      <section className="account-notice tp-fabric" role="alert" aria-label="다른 기기의 변경">
        <b className="account-notice__title">
          {gone ? `다른 기기에서 ${withJosa(name, '을/를')} 지웠어요` : `다른 기기에서 ${withJosa(name, '이/가')} 바뀌었어요`}
        </b>
        <p className="account-notice__text">
          이 기기에서 고친 내용이 아직 저장되지 않았어요. 어느 쪽을 남길지 골라 주세요.
        </p>
        <div className="account-notice__actions">
          <button type="button" className="account-notice__btn account-notice__btn--main" disabled={busy} onClick={() => choose('mine')}>
            이 기기 내용 남기기
          </button>
          <button type="button" className="account-notice__btn" disabled={busy} onClick={() => choose('theirs')}>
            {gone ? '지운 대로 두기' : '다른 기기 내용 쓰기'}
          </button>
        </div>
      </section>
    )
  }

  return null
}

const LATER_KEY = 'trippatch.guestMove.later'

function laterSet(): boolean {
  try {
    return sessionStorage.getItem(LATER_KEY) === '1'
  } catch {
    return false
  }
}

export function GuestMoveNotice() {
  const { guestToMove, moveGuestTrips } = useTrip()
  const [later, setLater] = useState(laterSet)

  function putOff() {
    try {
      sessionStorage.setItem(LATER_KEY, '1')
    } catch {
      // no storage (private mode): hidden until the next load
    }
    setLater(true)
  }

  // One slim strip (QA 2026-12-07: the full card was a third of the trip list). × puts it off for
  // this visit; the two real answers stay one tap away.
  if (guestToMove > 0 && !later) {
    return (
      <section className="guest-strip" role="region" aria-label="이 기기의 여행 옮기기">
        <p className="guest-strip__text">
          <b>로그인 전에 만든 여행 {guestToMove}개</b>
          <span>계정으로 옮기면 다른 기기에서도 보여요</span>
        </p>
        <div className="guest-strip__actions">
          <button type="button" className="guest-strip__main" onClick={() => moveGuestTrips(true)}>
            옮기기
          </button>
          <button type="button" className="guest-strip__quiet" onClick={() => moveGuestTrips(false)}>
            이 기기에만
          </button>
        </div>
        <button type="button" className="guest-strip__close" aria-label="나중에 묻기" onClick={putOff}>
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d="M3 3l8 8M11 3l-8 8" />
          </svg>
        </button>
      </section>
    )
  }

  return null
}
