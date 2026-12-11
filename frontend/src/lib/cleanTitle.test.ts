import { describe, expect, it } from 'vitest'
import { cleanTitle } from './cleanTitle'

describe('cleanTitle', () => {
  it('drops decoration and the spaces it leaves', () => {
    expect(cleanTitle('시부야 스카이 ★예약 14:00★')).toBe('시부야 스카이 예약 14:00')
    expect(cleanTitle('♥ 디즈니씨 ✨')).toBe('디즈니씨')
    expect(cleanTitle('라멘 🍜 먹기')).toBe('라멘 먹기')
  })
  it('keeps plain titles, brackets and numbers', () => {
    expect(cleanTitle('오모테산도 힐즈 (쇼핑) 2층')).toBe('오모테산도 힐즈 (쇼핑) 2층')
  })
  it('keeps the original when only decoration was there', () => {
    expect(cleanTitle('★★')).toBe('★★')
  })
})
