// "Today" and "now" at the destination (decision 2026-12-07): the trip's own time zone, read from
// Google with the day's place names (lib/zones). Before, the phone's clock: a phone still in
// Seoul called a Prague café 11 minutes late at 09:41 Prague time, and stamped "17:32에 박음질".
// The phone's clock is the fallback while the zone is not known yet.
// No GPS (decision 2026-11-17): where the user is comes from the user, never from here.
import type { Trip, TripDay, TripItem } from '../store/trip'
import { tripZone } from './zones'

export type Now = { date: string; minutes: number }

/** Date and minutes now in `zone` (an IANA name), or on the phone's clock without one. */
export function deviceNow(zone?: string | null, at: Date = new Date()): Now {
  if (zone) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(at)
      const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00'
      return { date: `${get('year')}-${get('month')}-${get('day')}`, minutes: Number(get('hour')) * 60 + Number(get('minute')) }
    } catch {
      // an unknown zone name: the phone's clock below
    }
  }
  const d = at
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return { date, minutes: d.getHours() * 60 + d.getMinutes() }
}

/** "Now" at the trip's destination (the phone's clock until its zone is known). */
export function tripNow(trip: Pick<Trip, 'hotel' | 'days'> | null | undefined, at: Date = new Date()): Now {
  return deviceNow(trip ? tripZone(trip) : null, at)
}

/** First item not finished yet on the day being travelled; on any other day, the first item. */
export function nextItem(day: TripDay, isToday: boolean, now: number): TripItem | undefined {
  const timed = day.items.filter((it) => it.start != null && !it.dropped)
  return isToday ? timed.find((it) => (it.end ?? it.start!) > now) : timed[0]
}

export type TripPhase = 'ongoing' | 'upcoming' | 'past'

export function tripPhase(trip: Pick<Trip, 'startDate' | 'endDate'>, today: string): TripPhase {
  if (today < trip.startDate) return 'upcoming'
  if (today > trip.endDate) return 'past'
  return 'ongoing'
}

/** Items the user still has to settle (place not picked, or no usable time). Days before `today`
 *  are not counted: they cannot be edited any more (lib/tripEdit), so there is nothing to do. */
export function needsCheck(trip: Pick<Trip, 'days'>, today: string): number {
  return trip.days
    .filter((d) => d.date >= today)
    .flatMap((d) => d.items)
    .filter((it) => !it.dropped && (!it.placeId || it.start == null || it.end == null || it.end <= it.start)).length
}

/** The trip to open on "/" when none is chosen (a new device, the chosen one deleted): the one
 *  being travelled, else the next one coming, else the one that ended last. null: no trips. */
export function pickTrip<T extends Pick<Trip, 'id' | 'startDate' | 'endDate'>>(trips: T[], today: string): T | null {
  const ongoing = trips.filter((t) => tripPhase(t, today) === 'ongoing')
  if (ongoing.length) return ongoing.reduce((a, b) => (b.startDate > a.startDate ? b : a))
  const upcoming = trips.filter((t) => tripPhase(t, today) === 'upcoming')
  if (upcoming.length) return upcoming.reduce((a, b) => (b.startDate < a.startDate ? b : a))
  return trips.length ? trips.reduce((a, b) => (b.endDate > a.endDate ? b : a)) : null
}
