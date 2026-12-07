import { describe, expect, it } from 'vitest'
import type { TripDay } from '../store/trip'
import { deviceNow, needsCheck, pickTrip } from './today'

const t = (id: string, startDate: string, endDate: string) => ({ id, startDate, endDate })

describe('needsCheck', () => {
  it('counts unsettled pieces of today and later only', () => {
    const day = (date: string) => ({ date, items: [{ placeId: null, start: 600, end: 660 }] }) as unknown as TripDay
    const trip = { days: [day('2026-11-23'), day('2026-11-24'), day('2026-11-25')] }
    expect(needsCheck(trip, '2026-11-24')).toBe(2)
  })
})

describe('pickTrip', () => {
  const trips = [t('past', '2026-10-01', '2026-10-04'), t('later', '2026-12-20', '2026-12-24'), t('soon', '2026-12-01', '2026-12-04')]
  it('opens the trip being travelled first', () => {
    expect(pickTrip([...trips, t('now', '2026-11-22', '2026-11-26')], '2026-11-24')?.id).toBe('now')
  })
  it('else the next one coming', () => {
    expect(pickTrip(trips, '2026-11-24')?.id).toBe('soon')
  })
  it('else the one that ended last, and nothing for no trips', () => {
    expect(pickTrip([t('a', '2026-01-01', '2026-01-03'), t('b', '2026-05-01', '2026-05-03')], '2026-11-24')?.id).toBe('b')
    expect(pickTrip([], '2026-11-24')).toBeNull()
  })
})

describe('deviceNow at the destination', () => {
  it('reads the clock in the trip zone, not the phone', () => {
    // 2026-12-07 08:41 UTC = 17:41 in Seoul = 09:41 in Prague (QA 2026-12-07).
    const at = new Date('2026-12-07T08:41:00Z')
    expect(deviceNow('Europe/Prague', at)).toEqual({ date: '2026-12-07', minutes: 9 * 60 + 41 })
    expect(deviceNow('Asia/Seoul', at)).toEqual({ date: '2026-12-07', minutes: 17 * 60 + 41 })
    // The date turns at the destination's midnight.
    expect(deviceNow('America/New_York', at).date).toBe('2026-12-07')
    expect(deviceNow('America/New_York', new Date('2026-12-07T03:00:00Z')).date).toBe('2026-12-06')
  })

  it('falls back to the phone for an unknown zone', () => {
    const at = new Date('2026-12-07T08:41:00Z')
    expect(deviceNow('Not/AZone', at)).toEqual(deviceNow(null, at))
  })
})
