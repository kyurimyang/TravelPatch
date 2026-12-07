import { useEffect } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import type { BuiltPlan, DisruptionEvent, RecoveryResult } from '../api/types'
import { OP_LABEL } from '../components/DiffRow'
import { DEFAULT_ICON, iconsById } from '../lib/placeIcons'
import { holeArt } from '../lib/holeArt'
import { strategyLabel } from '../lib/strategy'
import { applyPatch, patchFrom } from '../lib/patches'
import { dayKept } from '../lib/kept'
import type { RecoverySource, RecoveryState } from '../lib/recovery'
import type { PatchChange } from '../lib/patches'
import { exitFlow, loginPath } from '../lib/nav'
import { ExitLink } from '../components/ExitLink'
import { formatTime } from '../lib/time'
import { shiftSentence, timeShift } from '../lib/shift'
import { useAuth } from '../store/auth'
import { useTrip } from '../store/trip'
import { deviceNow } from '../lib/today'
import './Stitched.css'

export default function Stitched() {
  const navigate = useNavigate()
  const navState = useLocation().state as {
    result?: RecoveryResult
    plan?: BuiltPlan
    source?: RecoverySource
    chips?: string[]
    eventType?: DisruptionEvent['type']
    patchId?: string
    titles?: Record<string, string>
    substitutePlaces?: Record<string, string>
    back?: RecoveryState
    added?: PatchChange['added'] | null
    /** Set on this history entry once its patch is stitched: coming back does not stitch again. */
    stitched?: boolean
  } | null
  const { trip, stitch, unstitch } = useTrip()
  const { user } = useAuth()
  const result = navState?.result
  const date = navState?.plan?.day.date ?? null
  // A day patched ahead (구멍 미리 덧대기) is not "today" (QA 2026-12-04: D-16 read "오늘의 원단").
  const dayWord = !date || date === deviceNow(navState?.plan?.day.timezone).date ? '오늘' : '이날'
  // Only a registered trip is saved; the example trip is a demo and leaves nothing behind.
  const saves = navState?.source === 'trip' && !!navState.patchId && !!date

  // Stitch on arrival. Idempotent by patch id, so StrictMode's second run changes nothing. The
  // entry is then marked: after "패치 풀고 고치기", browser forward must not put the patch back.
  useEffect(() => {
    if (!saves || !result || navState?.stitched) return
    stitch(patchFrom(navState!.patchId!, date!, result, navState?.chips ?? [], new Date().toISOString(), navState?.eventType ?? null, navState?.added ?? null, navState?.substitutePlaces ?? {}))
    navigate('.', { replace: true, state: { ...navState, stitched: true } })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const takenOff = saves && !!navState?.stitched && !!trip && !trip.patches.some((p) => p.id === navState.patchId)

  function undo() {
    if (saves) unstitch(navState!.patchId!)
    // Back to choosing a patch for the same hole (this screen replaced that one).
    if (navState?.back) navigate('/recover/patch', { replace: true, state: navState.back })
    else exitFlow(navigate, 'recover')
  }
  const titles = navState?.titles ?? {}
  const activities = new Map((navState?.plan?.activities ?? []).map((a) => [a.id, a]))
  const iconOf = iconsById(navState?.source === 'trip' ? trip : null, navState?.plan?.activities ?? [])

  // Opened without a chosen patch (e.g. typed URL): nothing to show.
  if (!result || takenOff) {
    return (
      <div className="stitched">
        <header className="stitched__head tp-pinked-bottom">일정을 바꿨어요 · 박음질 완료</header>
        <div className="stitched__body">
          <p>{takenOff ? '이 패치는 이미 풀었어요.' : '박음질한 패치가 없어요.'}</p>
          <Link className="tp-btn-primary tp-denim" to="/" replace>
            오늘 일정으로
          </Link>
        </div>
      </div>
    )
  }

  const shift = timeShift(result)
  // A saved trip: the share of the day's original plan left after this patch (lib/kept.ts), not
  // the patch's own rate, which leaves out the places already visited and earlier patches.
  // Computed with the patch applied here, so the number is right before the stitch effect runs.
  const withPatch =
    saves && trip ? applyPatch(trip, patchFrom(navState!.patchId!, date!, result, [], '', null, navState?.added ?? null, navState?.substitutePlaces ?? {})) : null
  const rate = Math.floor((withPatch ? dayKept(withPatch, date!) : result.preservation_rate) * 100)
  const dropped = result.changes.filter((c) => c.op === 'drop').length
  const changed = result.changes.filter((c) => c.op !== 'keep' && c.op !== 'drop').length
  const rows = result.changes
    .filter((c) => c.op !== 'drop' && c.after)
    .sort((a, b) => a.after!.start - b.after!.start)

  return (
    <div className="stitched">
      <header className="stitched__head tp-pinked-bottom">일정을 바꿨어요 · 박음질 완료</header>

      <div className="stitched__body">
        <div className="stitched__hero">
          <img src={holeArt(navState?.eventType)} alt="" aria-hidden="true" />
          {/* Round down, same as everywhere else: a plan that changed something must not read 100%. */}
          {/* "100%" alone reads as "nothing changed": a day pushed back says so instead. */}
          {rate === 100 && shift ? (
            <h1>
              빠진 조각 없이
              <br />
              다시 박음질했어요
            </h1>
          ) : (
            <h1>
              원래 계획의 {rate}%를
              <br />
              지켰어요
            </h1>
          )}
          <p>‘{strategyLabel(result.strategy)}’ 패치로 {dayWord}의 원단을 박음질했어요.</p>
          {shiftSentence(shift) && <p>{shiftSentence(shift)}</p>}
        </div>

        <div className="stitched__stats">
          <div>
            <span>바뀐 조각</span>
            <b>{changed}개</b>
          </div>
          <div>
            <span>뺀 조각</span>
            <b>{dropped}개</b>
          </div>
        </div>

        <section className="stitched__day tp-fabric" aria-label={`새 ${dayWord} 일정`}>
          <h2>새로 박음질한 {dayWord}</h2>
          <ul>
            {rows.map((c) => {
              const a = activities.get(c.activity_id)
              const patched = c.op !== 'keep'
              return (
                <li key={c.activity_id} className={patched ? 'stitched__row--patched' : undefined}>
                  <span className="stitched__time">{formatTime(c.after!.start)}</span>
                  <img src={iconOf.get(c.activity_id) ?? DEFAULT_ICON} alt="" aria-hidden="true" />
                  <span className="stitched__text">
                    <b>
                      {c.substitute_id
                        ? (titles[c.substitute_id] ?? '다른 곳')
                        : (titles[c.activity_id] ?? a?.title ?? c.activity_id)}
                    </b>
                    <span>
                      {patched && c.before ? `${formatTime(c.before.start)}에서 ${OP_LABEL[c.op]}` : '그대로'}
                    </span>
                  </span>
                  {patched && <span className="stitched__chip tp-tagstitch">패치</span>}
                </li>
              )
            })}
          </ul>
        </section>

        <p className="stitched__note">
          {saves
            ? '여행 일정에 반영했어요. ‘되돌리기’를 누르면 원래대로 돌아가요.'
            : '예시 여행이라 저장하지 않았어요.'}
        </p>
        {/* A guest's trip lives on this device only: right after the first patch is when keeping
            it is worth a sign-in (2026-12-02). After sign-in the store offers to move it in. */}
        {saves && !user && (
          <p className="stitched__account">
            이 여행은 이 기기에만 저장돼요. 다른 기기에서도 보려면{' '}
            <Link to={loginPath('/')}>로그인</Link>해 주세요.
          </p>
        )}
      </div>

      <div className="stitched__bar tp-pinked-top">
        <button type="button" className="stitched__undo" onClick={undo}>
          되돌리기 <span className="tp-sub">실 풀기</span>
        </button>
        {navState?.source === 'sample' ? (
          // The example just showed what a patch does: the next step is the user's own trip.
          <Link className="tp-btn-primary tp-denim" to="/new" replace>
            내 여행으로 해 보기
          </Link>
        ) : (
          <ExitLink flow="recover" className="tp-btn-primary tp-denim">
            {dayWord} 일정으로
          </ExitLink>
        )}
      </div>
    </div>
  )
}
