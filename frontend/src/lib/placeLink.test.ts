import { describe, expect, it } from 'vitest'
import { mapsUrl, placeLabel, sameName } from './placeLink'

describe('placeLabel', () => {
  it('shows the place the user wrote under an activity title', () => {
    expect(placeLabel({ title: '아침 식사', placeQuery: '금수복국 해운대본점' })).toBe('금수복국 해운대본점')
  })
  it('says nothing when the place would only repeat the title', () => {
    expect(placeLabel({ title: '부산 타워', placeQuery: '부산타워' })).toBeNull()
  })
  it('says nothing without a place', () => {
    expect(placeLabel({ title: '쇼핑', placeQuery: null })).toBeNull()
    expect(placeLabel({ title: '쇼핑' })).toBeNull()
  })
})

describe('mapsUrl', () => {
  it('opens the picked place in Google Maps by its id', () => {
    const url = new URL(mapsUrl({ title: '저녁 식사', placeQuery: '양산집', placeId: 'ChIJ123' })!)
    expect(url.origin + url.pathname).toBe('https://www.google.com/maps/search/')
    expect(url.searchParams.get('query')).toBe('양산집')
    expect(url.searchParams.get('query_place_id')).toBe('ChIJ123')
  })
  it('has no link before a place is picked', () => {
    expect(mapsUrl({ title: '저녁 식사', placeQuery: '양산집', placeId: null })).toBeNull()
  })
})

describe('sameName', () => {
  it('hides a Google name that only respells the title', () => {
    expect(sameName('프라하 천문시계 (Prague Astronomical Clock)', '프라하 천문 시계')).toBe(true)
    expect(sameName('구시가지 광장 (Old Town Square)', '구시가 광장')).toBe(true)
    expect(sameName('하벨 시장 (Havelské tržiště)', '하벨시장')).toBe(true)
  })
  it('keeps a Google name that says more', () => {
    expect(sameName('프라하 숙소 도착 및 짐 보관', '마메종 레지던스 다운타운 프라하')).toBe(false)
    expect(sameName('유대인 지구 (Josefov)', '유대인 시청사')).toBe(false)
  })
})
