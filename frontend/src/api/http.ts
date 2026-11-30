import { supabase } from '../lib/supabase'

// Backend problems the UI should tell apart from a network failure.
export class ApiError extends Error {
  readonly status: number
  /** Set when the server says why (Google failures: PLACES_QUOTA, PLACES_AUTH, ...). */
  readonly code?: string
  /** The user's own names of the places that failed, when the server knows them. */
  readonly places: string[]

  constructor(status: number, message: string, code?: string, places: string[] = []) {
    super(message)
    this.status = status
    this.code = code
    this.places = places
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

/** A signed-in user's token, so the server does not count the call against the guest limit
 * (decision 2026-11-22). getSession() refreshes an expired token before handing it over. */
async function authHeader(): Promise<Record<string, string>> {
  if (!supabase) return {}
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  return token ? { Authorization: `Bearer ${token}` } : {}
}

/** What to tell the user for the two answers about who is calling, or null for any other error. */
/** Why a place lookup failed, in words the user can act on. `fallback` is for answers that are
 * not about places at all. The server's own wording stays in the network tab (error `detail`). */
export function placesMessage(e: unknown, fallback: string): string {
  const access = accessMessage(e)
  if (access) return access
  if (e instanceof RequestTimeoutError)
    return '서버가 아직 깨어나는 중이거나 응답이 늦어요. 30초쯤 뒤에 다시 눌러 주세요.'
  if (e instanceof TypeError) return '서버에 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.'
  if (!(e instanceof ApiError)) return fallback
  const which = e.places.length > 0 ? `${e.places.map((n) => `'${n}'`).join(', ')} 장소를 ` : '장소 정보를 '
  switch (e.code) {
    case 'PLACES_QUOTA':
      return '지금 장소 조회 한도(Google)가 찼어요. 잠시 뒤에 다시 해 보고, 계속되면 Google Cloud의 Places 일일 할당량을 확인해 주세요.'
    case 'PLACES_AUTH':
      return '서버의 Google 장소 키가 거절됐어요. API 키 제한, Places API (New) 사용 설정, 결제 상태를 확인해 주세요.'
    case 'PLACES_NOT_FOUND':
      return `${which}Google에서 찾지 못했어요. 장소가 사라졌거나 저장된 정보가 오래됐을 수 있어요. 여행에서 그 장소를 다시 골라 주세요.`
    case 'PLACES_UNAVAILABLE':
      return 'Google 장소 서버가 잠깐 응답하지 않아요. 잠시 뒤 다시 시도해 주세요.'
    case 'PLACES_ERROR':
      return `${which}불러오지 못했어요. 문제가 계속되면 알려 주세요.`
  }
  return e.status === 503
    ? '장소 검색이 아직 설정되지 않았어요. 서버에 장소 검색 키가 있는지 확인해 주세요.'
    : fallback
}

export function accessMessage(e: unknown): string | null {
  if (!(e instanceof ApiError)) return null
  // Signed-in users have a daily limit too (2026-11-23), only a larger one.
  if (e.status === 429) return '오늘 쓸 수 있는 횟수를 다 썼어요. 내일 다시 쓸 수 있고, 게스트라면 로그인하면 더 쓸 수 있어요.'
  if (e.status === 401) return '로그인이 만료됐어요. 다시 로그인해 주세요.'
  return null
}

async function fetchWithTimeout(path: string, init: RequestInit, ms: number): Promise<Response> {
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
    // FastAPI puts the reason in `detail` (a string for 501/503, an object for Google failures (502), a list for 422).
    const err = (await res.json().catch(() => null)) as { detail?: unknown } | null
    const d = err?.detail
    if (d && typeof d === 'object' && !Array.isArray(d)) {
      // Google failures: { code, message, places } (backend/app/routers/places_errors.py)
      const o = d as { code?: unknown; message?: unknown; places?: unknown }
      const places = Array.isArray(o.places) ? o.places.filter((x): x is string => typeof x === 'string') : []
      throw new ApiError(
        res.status,
        typeof o.message === 'string' ? o.message : res.statusText,
        typeof o.code === 'string' ? o.code : undefined,
        places,
      )
    }
    throw new ApiError(res.status, typeof d === 'string' ? d : res.statusText)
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
