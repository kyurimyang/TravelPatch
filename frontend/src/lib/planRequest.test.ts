// QA 2026-12-04: a first day that opens with "부산역 도착" started from the hotel, so every piece
// slid 40 minutes before the hole was even looked at. Without an arrival flight the first day
// now starts at its earliest piece; other days and flight days are as before.
import { describe, expect, it } from 'vitest'
import type { Trip, TripItem } from '../store/trip'
import { planRequestFor } from './recovery'

const item = (id: string, start: number, placeId: string): TripItem => ({
  id,
  title: id,
  category: 'sightseeing',
  start,
  end: start + 60,
  durationEstimated: false,
  reservationTime: null,
  note: null,
  placeId,
  tier: 'nice',
})

const trip = (arrival: Trip['arrival'] = null): Trip => ({
  id: 't1',
  city: '부산',
  startDate: '2026-12-20',
  endDate: '2026-12-21',
  hotel: { title: '숙소', placeId: 'p_hotel' },
  travelMode: 'transit',
  endDeadline: 22 * 60,
  arrival,
  departure: null,
  // Listed out of time order on purpose: the earliest piece is the start, not the first row.
  days: [
    { date: '2026-12-20', label: null, items: [item('market', 960, 'p_market'), item('station', 600, 'p_station')], issues: [] },
    { date: '2026-12-21', label: null, items: [item('beach', 570, 'p_beach')], issues: [] },
  ],
  patches: [],
})

const request = (t: Trip, day: number) => {
  const req = planRequestFor(t, day)
  if ('problem' in req) throw new Error(req.problem)
  return req
}

describe('planRequestFor start place', () => {
  it('starts the first day at its earliest piece', () => {
    expect(request(trip(), 0).start_place_id).toBe('p_station')
  })

  it('starts later days at the hotel', () => {
    expect(request(trip(), 1).start_place_id).toBeNull()
  })

  it('leaves an arrival day to the airport', () => {
    const arrival = { time: 480, airport: { title: '김해공항', placeId: 'p_airport' }, bufferMinutes: null }
    const req = request(trip(arrival), 0)
    expect(req.start_place_id).toBeNull()
    expect(req.arrival?.airport_place_id).toBe('p_airport')
  })
})
