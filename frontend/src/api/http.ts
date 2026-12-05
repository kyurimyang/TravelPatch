import { supabase } from '../lib/supabase'

// Backend problems the UI should tell apart from a network failure.
export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** No answer in time: the server or the network is stuck. The UI shows its "try again" message
 * instead of a loader that never ends (review 2026-11-19, A7). */
export class RequestTimeoutError extends Error {
  constructor(path: string, ms: number) {
    super(`${path}: no answer in ${ms} ms`)
    this.name = 'RequestTimeoutError'
  }
}

/** Most calls answer in a few seconds (places, plan build, engine). */
export const DEFAULT_TIMEOUT_MS = 20_000
/** Calls that wait on the LLM, which the server may ask twice (invariant 4). Draft values. */
export const LLM_TIMEOUT_MS = 60_000

export type RequestOptions = { timeoutMs?: number }

/** How long a sleeping server may take to wake (Render's free plan sleeps after 15 idle minutes
 * and takes tens of seconds to start). Draft value. */
export const WAKE_TIMEOUT_MS = 90_000

let waking: Promise<void> | null = null

/** Wake the API server as the app opens (QA 2026-12-04): the user reads the first screen while
 * it starts, and the first real call waits for it instead of timing out at 20 s on a cold
 * server. Never fails: an unreachable server shows up on the real call, with its own message. */
export function wakeServer(): Promise<void> {
  waking ??= fetch('/api/health', { signal: AbortSignal.timeout(WAKE_TIMEOUT_MS) }).then(
    () => undefined,
    () => undefined,
  )
  return waking
}

/** A signed-in user's token, so the server does not count the call against the guest limit
 * (decision 2026-11-22). getSession() refreshes an expired token before handing it over. */
async function authHeader(): Promise<Record<string, string>> {
  if (!supabase) return {}
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  return token ? { Authorization: `Bearer ${token}` } : {}
}

/** What to tell the user for the two answers about who is calling, or null for any other error. */
export function accessMessage(e: unknown): string | null {
  if (!(e instanceof ApiError)) return null
  // Google's own daily limit (the server passes its 429 on as a 502 with Google's words, see
  // backend services/places_client). Not "try again in a moment": it resets at midnight Pacific
  // time, 17:00 in Korea (QA 2026-12-05: the screen said "잠시 뒤" all night).
  if (e.status === 502 && e.message.includes('HTTP 429')) {
    return '오늘 쓸 수 있는 장소 조회 한도를 다 썼어요. 한국 시간 오후 5시가 지나면 다시 쓸 수 있어요.'
  }
  // Signed-in users have a daily limit too (2026-11-23), only a larger one.
  if (e.status === 429) return '오늘 쓸 수 있는 횟수를 다 썼어요. 내일 다시 쓸 수 있고, 게스트라면 로그인하면 더 쓸 수 있어요.'
  if (e.status === 401) return '로그인이 만료됐어요. 다시 로그인해 주세요.'
  return null
}

async function fetchWithTimeout(path: string, init: RequestInit, ms: number): Promise<Response> {
  // A call's own clock starts once the server is up (only while the wake-up started by the
  // app is still on its way; tests and later calls go straight through).
  if (waking) await waking
  const headers = { ...(init.headers as Record<string, string> | undefined), ...(await authHeader()) }
  init = { ...init, headers }
  const ctrl = new AbortController()
  // Our own timer, not AbortSignal.timeout(): it is cleared as soon as the answer is in.
  const timer = setTimeout(() => ctrl.abort(new RequestTimeoutError(path, ms)), ms)
  try {
    return await fetch(`/api${path}`, { ...init, signal: ctrl.signal })
  } catch (e) {
    throw ctrl.signal.aborted ? ctrl.signal.reason : e
  } finally {
    clearTimeout(timer)
  }
}

async function readJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    // FastAPI puts the reason in `detail` (a string for 501/502/503, a list for 422).
    const err = (await res.json().catch(() => null)) as { detail?: unknown } | null
    const detail = typeof err?.detail === 'string' ? err.detail : res.statusText
    throw new ApiError(res.status, detail)
  }
  return (await res.json()) as T
}

export async function postJson<T>(path: string, body: unknown, opts: RequestOptions = {}): Promise<T> {
  const init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
  return readJson<T>(await fetchWithTimeout(path, init, opts.timeoutMs ?? DEFAULT_TIMEOUT_MS))
}

/** DELETE; resolves on any 2xx (the server answers 204 with no body). */
export async function deleteRequest(path: string, opts: RequestOptions = {}): Promise<void> {
  const res = await fetchWithTimeout(path, { method: 'DELETE' }, opts.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  if (!res.ok) await readJson<never>(res)
}

export async function getJson<T>(
  path: string,
  params: Record<string, string | undefined>,
  opts: RequestOptions = {},
): Promise<T> {
  const query = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') query.set(k, v)
  return readJson<T>(await fetchWithTimeout(`${path}?${query}`, {}, opts.timeoutMs ?? DEFAULT_TIMEOUT_MS))
}
