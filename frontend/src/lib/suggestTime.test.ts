import { describe, expect, it } from 'vitest'
import type { TripItem } from '../store/trip'
import { suggestTime } from './suggestTime'

const item = (start: number | null, end: number | null) => ({ id: 'x', start, end }) as unknown as TripItem

describe('suggestTime', () => {
  it('follows the piece before, an hour long', () => {
    expect(suggestTime(item(null, null), item(600, 692))).toEqual({ start: 695, end: 755 })
  })
  it('starts the day at 09:00 when nothing comes before', () => {
    expect(suggestTime(item(null, null), undefined)).toEqual({ start: 540, end: 600 })
  })
  it('keeps the time the user wrote: a start alone, or an end alone', () => {
    expect(suggestTime(item(750, null), undefined)).toEqual({ start: 750, end: 810 })
    expect(suggestTime(item(null, 900), undefined)).toEqual({ start: 840, end: 900 })
  })
  it('stays inside the day', () => {
    expect(suggestTime(item(null, null), item(1380, 1430)).end).toBeLessThan(24 * 60)
  })
})
