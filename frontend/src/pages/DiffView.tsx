import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { createRecovery, lockActivities, restoreActivity } from '../api/recoveries'
import type { Counterfactual, RecoveryInput, RecoveryResponse, RecoveryResult } from '../api/types'
import { CandidateCard } from '../components/CandidateCard'
import { SummaryBar } from '../components/SummaryBar'
import { WhyPanel } from '../components/WhyPanel'
import { holeArt } from '../lib/holeArt'
import { reasonTag } from '../lib/reasons'
import { StateCard } from '../components/StateCard'
import { StitchLoader } from '../components/StitchLoader'
import { ExitLink } from '../components/ExitLink'
import { useFlowTitle } from '../layout/flowTitle'
import { SHOW_LEG_CHIPS } from '../lib/features'
import { iconsById } from '../lib/placeIcons'
import { inputFor, titlesOf, type RecoveryState } from '../lib/recovery'
import { strategyLabel } from '../lib/strategy'
import { withJosa } from '../lib/josa'
import { tabLine } from '../lib/patchText'
import { PieceStrip } from '../components/PieceStrip'
import sample from '../mocks/scenarioAInput.json'
import { useTrip } from '../store/trip'
import { dayKept } from '../lib/kept'
import { applyPatch, patchFrom } from '../lib/patches'
import './DiffView.css'

// Cloth for each candidate's swatch, in candidate order.
const SWATCHES = ['check', 'stripe', 'plaid'] as const

// Headline when there are no chips (the page was opened directly): say what kind of hole it is.
const HOLE_TITLE: Record<string, string> = {
  DELAY: '출발이 늦어졌어요',
  WEATHER: '비 때문에 밖이 어려워요',
  CLOSURE: '가려던 곳이 문을 닫았어요',
  FATIGUE: '많이 걷기 힘들어요',
  EXTEND: '더 머물고 싶어요',
  WAIT: '기다려야 하는 곳이 생겼어요',
  RESERVATION_CHANGE: '예약 시간이 바뀌었어요',
}

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'done'; response: RecoveryResponse }

// The day to patch comes from Recover in router state. Opened without it (refresh, typed URL,
// reopened tab) there is nothing to patch: start over on Recover. Never show the sample day in
// place of the user's own (it used to fall back to scenario A here).
export default function DiffView() {
  const nav = useLocation().state as RecoveryState | null
  if (!nav?.plan) return <Navigate to="/recover" replace />
  return <DiffViewScreen nav={nav} />
}

function DiffViewScreen({ nav }: { nav: RecoveryState }) {
  const { trip } = useTrip()
  const plan = nav.plan
  const source = nav.source
  const event = nav?.event ?? (sample as unknown as RecoveryInput).event
  const chips = nav?.chips ?? []
  const baseInput = inputFor(plan, event, nav?.visited ?? [], nav?.moreEvents ?? [], nav?.wishes ?? [], {
    keepPlace: nav?.keepPlace,
    mayCut: nav?.mayCut,
  })
  const waitIds = new Set(
    [event, ...(nav?.moreEvents ?? [])].flatMap((e) => (e.type === 'WAIT' ? [e.activity_id] : [])),
  )

  const [state, setState] = useState<State>({ status: 'loading' })
  const [picked, setPicked] = useState(0)
  // One recommended patch first (user test 2026-12-03: "서비스가 어려워요"); the other candidates
  // open on request, so a first-time user is not asked to compare three plans at once.
  const [showOthers, setShowOthers] = useState(false)
  // A "what if I keep X" plan the user switched to, per strategy, with the input that keeps X
  // (keep_ids, 2026-12-03). Shown instead of the candidate; a later restore or lock starts from
  // that input, so the restored piece is not dropped again.
  const [adopted, setAdopted] = useState<Record<string, { result: RecoveryResult; input: RecoveryInput }>>({})
  // The input each restore answer came with, until the user takes it (adopt) or not.
  const restoredInputs = useRef(new Map<string, RecoveryInput>())
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  useFlowTitle(
    '패치 고르기',
    state.status === 'done' && state.response.candidates.length > 0
      ? `후보 ${state.response.candidates.length}개`
      : undefined,
  )

  useEffect(() => {
    // `cancelled` drops a stale answer if the effect re-runs (StrictMode runs it twice in dev).
    let cancelled = false
    createRecovery(baseInput)
      .then((response) => !cancelled && setState({ status: 'done', response }))
      .catch((e: Error) => !cancelled && setState({ status: 'error', message: e.message }))
    return () => {
      cancelled = true
    }
    // baseInput is derived from the navigation state, which only changes together with event.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event, attempt])

  if (state.status === 'loading') {
    return (
      <StitchLoader
        steps={['구멍 크기를 재고 있어요', '덧댈 조각을 고르고 있어요', '원래 계획을 최대한 살리는 중이에요', '실을 꿰고 있어요']}
      />
    )
  }
  if (state.status === 'error') {
    return (
      <StateCard
        kind="error"
        title="패치를 찾다가 실이 엉켰어요"
        actions={
          <>
            <button
              type="button"
              className="tp-btn-primary tp-denim"
              onClick={() => {
                setState({ status: 'loading' })
                setAttempt((n) => n + 1)
              }}
            >
              다시 시도
            </button>
            <ExitLink flow="recover" className="tp-btn-quiet">
              원래 일정 그대로 두기
            </ExitLink>
          </>
        }
      >
        <p>{navigator.onLine ? '서버가 잠시 답하지 않아요. 잠깐 뒤 다시 해 주세요.' : '인터넷이 끊겨서 계산할 수 없어요.'}</p>
        <p>원래 일정은 그대로 남아 있어요.</p>
      </StateCard>
    )
  }

  const { candidates, blockers, relaxations } = state.response
  // No plan at all: the blocker screen explains why, and offers the musts to loosen.
  if (candidates.length === 0) {
    return (
      <Navigate
        to="/recover/blocked"
        replace
        state={{ blockers, relaxations, chips, titles: Object.fromEntries(titlesOf(baseInput)), back: nav }}
      />
    )
  }

  const candidate = candidates[picked]
  const taken = adopted[candidate.strategy]
  const result = taken?.result ?? candidate
  const isAdopted = taken != null
  // What stitching this patch would add to the trip (Stitched.tsx stitches the same).
  const added =
    event.type === 'MUST_VISIT' ? { title: event.title, category: event.category, placeId: nav.addedPlaceId ?? null } : null
  const date = plan.day.date ?? null
  // The same "원래 계획 N%" the stitch screen will show: the whole day's original plan.
  const dayRate =
    source === 'trip' && trip && date ? dayKept(applyPatch(trip, patchFrom('preview', date, result, [], '', null, added)), date) : null
  // The input the server really used (with searched substitutes and earlier locks).
  // Restore / lock take the input the server really used (visited already out), never the request.
  const currentInput =
    taken?.input ?? state.response.used_input ?? inputFor(plan, event, [], nav?.moreEvents ?? [], nav?.wishes ?? [])
  const titleOf = titlesOf(currentInput)
  // "지쳤어요" only shortens pieces Google's types call walking-heavy (backend constraint_builder).
  // With none on the day nothing is loosened for it: say so rather than show a patch that reads
  // as the answer to being tired (QA 2026-12-04). Unknown pieces carry needs_check (PieceStrip).
  const tiredButNothingToEase =
    [event, ...(nav?.moreEvents ?? [])].some((e) => e.type === 'FATIGUE') &&
    !currentInput.activities.some((a) => a.walking === true && a.id !== event.location_id)
  const iconOf = iconsById(source === 'trip' ? trip : null, currentInput.activities)
  // What the engine could not know (engine/candidate.py _flag_unknown_*): tiredness asks about
  // walking, rain about outdoors; anything else (a stand-in) about opening.
  const eventTypes = [event, ...(nav?.moreEvents ?? [])].map((e) => e.type)
  const checkReason = eventTypes.includes('FATIGUE') ? 'walking' : eventTypes.includes('WEATHER') ? 'rain' : 'open'

  async function restore(activityId: string): Promise<Counterfactual | null> {
    const res = await restoreActivity({ input: currentInput, strategy: candidate.strategy, activity_id: activityId })
    if (res.counterfactual && res.used_input) restoredInputs.current.set(`${candidate.strategy}|${activityId}`, res.used_input)
    return res.counterfactual ?? null
  }

  function adopt(cf: Counterfactual) {
    const input = restoredInputs.current.get(`${candidate.strategy}|${cf.restored_id}`) ?? currentInput
    setAdopted((a) => ({ ...a, [candidate.strategy]: { result: cf.result, input } }))
    setNotice(`${withJosa(titleOf.get(cf.restored_id) ?? '그 조각', '을/를')} 살린 안으로 바꿨어요.`)
  }

  // Back from an adopted "what if" to the candidate as the server gave it.
  function unadopt() {
    setAdopted((a) => {
      const rest = { ...a }
      delete rest[candidate.strategy]
      return rest
    })
    setNotice(null)
  }

  async function lock(activityId: string) {
    setBusy(true)
    setNotice(null)
    try {
      const res = await lockActivities({ input: currentInput, activity_ids: [activityId] })
      const name = titleOf.get(activityId) ?? '그 조각'
      if (res.candidates.length === 0) {
        setNotice(`${withJosa(name, '을/를')} 원래대로 두면 맞출 수 있는 일정이 없어요. 지금 안을 그대로 둘게요.`)
        return
      }
      // Stay on the same strategy if it still exists.
      const keep = res.candidates.findIndex((c) => c.strategy === candidate.strategy)
      setState({ status: 'done', response: res })
      setPicked(Math.max(0, keep))
      setAdopted({})
      setNotice(`${withJosa(name, '을/를')} 원래대로 고정하고 다시 맞췄어요.`)
    } catch {
      setNotice('다시 맞추지 못했어요. 잠시 뒤 다시 해 주세요.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="diff-view">
      <div className="diff-view__body">
        <section className="diff-view__hole" aria-label="구멍 요약">
          <img className="diff-view__hole-art" src={holeArt(event.type)} alt="" aria-hidden="true" />
          <span className="diff-view__hole-tag">풀린 실</span>
          <h1>{chips[0] ?? HOLE_TITLE[event.type] ?? '일정에 구멍이 났어요'}</h1>
          {chips.length > 1 && (
            <ul>
              {chips.slice(1).map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          )}
          <PieceStrip changes={result.changes} titleOf={titleOf} reason={checkReason} />
          {state.response.search_failed && (
            <p className="diff-view__notice" role="status">
              지금은 대체 장소를 검색하지 못했어요. 검색되면 대신 갈 곳이 있는 일정도 빠져 있을 수 있어요.
            </p>
          )}
          {tiredButNothingToEase && (
            <p className="diff-view__notice" role="status">
              많이 걷는 곳으로 확인된 조각이 없어서, 지친 것 때문에 줄인 곳은 없어요.
            </p>
          )}
        </section>

        {(candidates.length > 1 && showOthers) && (
        <div role="tablist" aria-label="패치 후보" className="diff-view__tabs">
          {candidates.map((c, i) => (
            <button
              key={c.strategy}
              type="button"
              role="tab"
              aria-selected={i === picked}
              onClick={() => setPicked(i)}
            >
              {/* A cloth sample per candidate, like swatches pinned to a card. */}
              <span className="diff-view__swatch" style={{ background: `var(--tp-${SWATCHES[i % SWATCHES.length]})` }} aria-hidden="true" />
              <span className="diff-view__tab-text">
                <b>{strategyLabel(c.strategy)}</b>
                <span>{tabLine(c)}</span>
              </span>
            </button>
          ))}
        </div>
        )}

        {/* The summary says what the patch does; the "추천 패치 · 균형 · ..." line above it said
            the same again (2026-12-11). The other plans stay one tap away. */}
        <SummaryBar result={result} dayRate={dayRate} />
        {candidates.length > 1 && !showOthers && (
          <button type="button" className="why__link diff-view__others" onClick={() => setShowOthers(true)}>
            다른 안 {candidates.length - 1}개도 보기
          </button>
        )}

        <section className="diff-view__preview" aria-label="선택한 패치 미리보기">
          {/* The whole day, kept pieces too, so the flow reads. The note above the button already
              says nothing is changed yet: no "아직 미리보기" tag as well (2026-12-11). */}
          <h2 className="diff-view__preview-head">패치하면 이렇게 돼요</h2>
          {busy && <StitchLoader size="inline" steps={['고정하고 다시 맞추는 중이에요']} />}
          {(notice || isAdopted) && (
            <p className="diff-view__notice" role="status">
              {notice ?? '살린 안을 보고 있어요.'}
              {isAdopted && (
                <>
                  {' '}
                  <button type="button" className="why__link" onClick={unadopt}>
                    원래 후보로 돌아가기
                  </button>
                </>
              )}
            </p>
          )}
          <CandidateCard
            // A new plan (adopted, locked, back to the candidate) starts its rows' panels afresh.
            key={`${candidate.strategy}|${(currentInput.keep_ids ?? []).join(',')}|${isAdopted}`}
            result={result}
            titleOf={titleOf}
            iconOf={iconOf}
            travel={SHOW_LEG_CHIPS ? currentInput.travel : undefined}
            mode={SHOW_LEG_CHIPS ? currentInput.day.travel_mode : undefined}
            tagOf={(change) => reasonTag(change, event, nav?.moreEvents ?? [], result.strategy)}
            // A piece made longer by a queue says "대기", not "연장": the user asked for no more time.
            labelOf={(change) =>
              change.op !== 'drop' && change.op !== 'substitute' && waitIds.has(change.activity_id) ? '대기' : undefined
            }
            renderDetail={(change) => (
              <WhyPanel
                change={change}
                titleOf={titleOf}
                onRestore={restore}
                onAdopt={adopt}
                onLock={lock}
                busy={busy}
              />
            )}
          />
        </section>

        <p className="diff-view__note">‘이 안으로 일정 바꾸기’를 누르기 전까지 원래 일정은 그대로 남아 있어요.</p>
      </div>

      <div className="diff-view__bar tp-pinked-top">
        <Link
          className="tp-btn-primary tp-denim"
          to="/recover/done"
          // replace: once stitched, back must not reopen the patch choice.
          replace
          state={{
            // To come back here with "실 풀기" (undo).
            back: nav,
            // MUST_VISIT: the new piece to add to the trip when stitched (lib/patches).
            added:
              event.type === 'MUST_VISIT'
                ? { title: event.title, category: event.category, placeId: nav.addedPlaceId ?? null }
                : null,
            result,
            source,
            plan,
            chips,
            eventType: event.type,
            // Made once here, so a re-render or StrictMode re-run of Stitched cannot save twice.
            patchId: `${plan.day.date ?? 'day'}-${Date.now()}`,
            titles: Object.fromEntries(titleOf),
            // Stand-ins' Google place ids: the stitched trip points at the new place (ids only).
            substitutePlaces: Object.fromEntries(
              (currentInput.substitutes ?? []).flatMap((s) => (s.place_id ? [[s.id, s.place_id]] : [])),
            ),
          }}
        >
          이 안으로 일정 바꾸기 <span className="tp-sub">박음질</span>
        </Link>
        <ExitLink flow="recover" className="tp-btn-quiet">
          그대로 둘게요
        </ExitLink>
      </div>
    </div>
  )
}
