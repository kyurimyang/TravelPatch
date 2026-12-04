// QA 2026-12-04: the free host sleeps after 15 idle minutes, and the first call after that could
// time out at 20 s while the server was still starting. The app now wakes it on open, and a
// call made meanwhile starts its own clock only once the server answers.
import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.resetModules() // the wake-up is kept per module: each test gets a fresh one
})

describe('waking the server', () => {
  it('asks /api/health once, however often it is called', async () => {
    const fetch = vi.fn(async (_url: string) => new Response('{"status":"ok"}'))
    vi.stubGlobal('fetch', fetch)
    const { wakeServer } = await import('./http')
    await Promise.all([wakeServer(), wakeServer()])
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0][0]).toBe('/api/health')
  })

  it('lets a call wait for a slow wake-up instead of timing out', async () => {
    vi.useFakeTimers()
    let wake: () => void = () => {}
    const fetch = vi.fn((url: string) =>
      url === '/api/health'
        ? new Promise<Response>((resolve) => (wake = () => resolve(new Response('{}'))))
        : Promise.resolve(new Response('{"a":1}')),
    )
    vi.stubGlobal('fetch', fetch)
    const { postJson, wakeServer } = await import('./http')
    void wakeServer()
    const req = postJson<{ a: number }>('/recoveries', {}, { timeoutMs: 5_000 })
    await vi.advanceTimersByTimeAsync(40_000) // a cold start, far past the call's own 5 s
    expect(fetch).toHaveBeenCalledTimes(1) // only the wake-up so far
    wake()
    await expect(req).resolves.toEqual({ a: 1 })
  })

  it('never fails, even when the server cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))))
    const { wakeServer } = await import('./http')
    await expect(wakeServer()).resolves.toBeUndefined()
  })
})
