import { postJson } from './http'
import type { AddPlaceRequest, AddPlaceResponse, BuiltPlan, PlanRequest } from './types'

// Opening the patch screen again (or any change to the trip object, which rebuilds `req`) asked
// Google again for every place of the day: about 11 Place Details calls a visit, and the daily
// limit ran out (2026-11-28). The same request within PLAN_TTL_MS reuses the answer. Memory only,
// for minutes: opening hours are never stored (Google terms, decision 2026-11-16).
export const PLAN_TTL_MS = 30 * 60 * 1000 // 10 -> 30 (2026-12-05): a day is looked at again and again
const plans = new Map<string, { at: number; plan: Promise<BuiltPlan> }>()

export function buildPlan(req: PlanRequest, now: number = Date.now()): Promise<BuiltPlan> {
  const key = JSON.stringify(req)
  const hit = plans.get(key)
  if (hit && now - hit.at < PLAN_TTL_MS) return hit.plan
  // The promise itself is kept, so two screens asking at once share one call.
  const plan = postJson<BuiltPlan>('/plans/build', req)
  plans.set(key, { at: now, plan })
  plan.catch(() => {
    if (plans.get(key)?.plan === plan) plans.delete(key) // a failure is asked again next time
  })
  return plan
}

/** Tests only: forget every cached plan. */
export function clearPlanCache(): void {
  plans.clear()
}

/** "꼭 가고 싶은 곳": a picked place -> the MUST_VISIT event + the day's travel table with it. */
export function addPlace(req: AddPlaceRequest): Promise<AddPlaceResponse> {
  return postJson<AddPlaceResponse>('/plans/add-place', req)
}
