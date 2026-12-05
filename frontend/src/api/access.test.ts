// QA 2026-12-05: Google's daily Place Details limit ran out and every screen said "잠시 뒤 다시
// 시도해 주세요" for hours. Google's 429 (passed on by the server as a 502) now says when it ends.
import { describe, expect, it } from 'vitest'
import { accessMessage, ApiError } from './http'

describe('access messages', () => {
  it("names Google's daily limit and when it resets", () => {
    const e = new ApiError(502, "Places returned HTTP 429: Quota exceeded for quota metric 'GetPlaceRequest'")
    expect(accessMessage(e)).toContain('오후 5시')
  })

  it('leaves other Google failures to the screen', () => {
    expect(accessMessage(new ApiError(502, 'Places returned HTTP 500: backend error'))).toBeNull()
  })

  it("keeps our own daily limit apart from Google's", () => {
    expect(accessMessage(new ApiError(429, 'daily limit reached (places)'))).toContain('로그인')
  })
})
