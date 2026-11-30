// A7 (review 2026-11-19): a request with no answer kept "읽는 중…" on screen forever.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, getJson, placesMessage, postJson, RequestTimeoutError } from './http'

/** A server that never answers; it only gives up when the request is aborted. */
function hangingFetch() {
  return vi.fn((_url: string, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))
    }),
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('request timeout', () => {
  it('gives up on a POST that never answers', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', hangingFetch())
    const req = postJson('/recoveries', {}, { timeoutMs: 5_000 })
    const done = expect(req).rejects.toBeInstanceOf(RequestTimeoutError)
    await vi.advanceTimersByTimeAsync(5_000)
    await done
  })

  it('gives up on a GET too, after the default', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', hangingFetch())
    const req = getJson('/places/search', { q: 'x' })
    const done = expect(req).rejects.toBeInstanceOf(RequestTimeoutError)
    await vi.advanceTimersByTimeAsync(20_000)
    await done
  })

  it('does not fire once the answer is in', async () => {
    vi.useFakeTimers()
    const ok = vi.fn(async () => new Response(JSON.stringify({ a: 1 }), { status: 200 }))
    vi.stubGlobal('fetch', ok)
    await expect(postJson('/x', {})).resolves.toEqual({ a: 1 })
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('placesMessage: the reason is not lost', () => {
  const answer = (status: number, detail: unknown) =>
    vi.fn(async () => new Response(JSON.stringify({ detail }), { status }))

  it('reads the code and the failed places from a Google failure', async () => {
    vi.stubGlobal('fetch', answer(502, { code: 'PLACES_NOT_FOUND', message: 'HTTP 404', places: ['이치란'] }))
    const e = (await postJson('/plans/build', {}).catch((x) => x)) as ApiError
    expect(e).toBeInstanceOf(ApiError)
    expect(e.code).toBe('PLACES_NOT_FOUND')
    expect(placesMessage(e, 'x')).toContain('이치란')
  })

  it('tells quota, key, and a sleeping server apart', async () => {
    vi.stubGlobal('fetch', answer(502, { code: 'PLACES_QUOTA', message: 'HTTP 429', places: [] }))
    const quota = placesMessage(await postJson('/x', {}).catch((x) => x), 'x')
    vi.stubGlobal('fetch', answer(502, { code: 'PLACES_AUTH', message: 'HTTP 403', places: [] }))
    const auth = placesMessage(await postJson('/x', {}).catch((x) => x), 'x')
    const asleep = placesMessage(new RequestTimeoutError('/plans/build', 20_000), 'x')
    expect(new Set([quota, auth, asleep, 'x']).size).toBe(4)
  })

  it('still understands a plain string detail', async () => {
    vi.stubGlobal('fetch', answer(503, 'GOOGLE_PLACES_API_KEY is not set'))
    const e = (await postJson('/x', {}).catch((x) => x)) as ApiError
    expect(e.message).toContain('GOOGLE_PLACES_API_KEY')
    expect(placesMessage(e, 'x')).toContain('설정되지')
  })
})
