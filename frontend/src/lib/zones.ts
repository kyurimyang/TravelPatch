// Time zones of places, by place id (decision 2026-12-07). Google gives a place's IANA zone with its
// name (api/places placeNames); a zone is not Google's content to keep away (CLAUDE.md: the Day
// keeps its zone), so it is remembered on this device and a trip's "now" is read with it
// (lib/today tripNow). Listeners let a screen redraw when a zone arrives.
import { useSyncExternalStore } from 'react'
import type { Trip } from '../store/trip'

const KEY = 'trippatch.zones.v1'
let zones: Record<string, string> = load()
let version = 0
const listeners = new Set<() => void>()

function load(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}

/** Keep zones that came with place names; tells the screens when one is new. */
export function rememberZones(found: Record<string, string | null | undefined>): void {
  let changed = false
  for (const [id, zone] of Object.entries(found)) {
    if (zone && zones[id] !== zone) {
      zones = { ...zones, [id]: zone }
      changed = true
    }
  }
  if (!changed) return
  try {
    localStorage.setItem(KEY, JSON.stringify(zones))
  } catch {
    // no storage: kept for this visit only
  }
  version += 1
  listeners.forEach((l) => l())
}

/** The trip's zone: its hotel's, else the first piece whose zone is known. null: not known yet. */
export function tripZone(trip: Pick<Trip, 'hotel' | 'days'>): string | null {
  const hotel = trip.hotel?.placeId
  if (hotel && zones[hotel]) return zones[hotel]
  for (const day of trip.days) {
    for (const it of day.items) {
      if (it.placeId && zones[it.placeId]) return zones[it.placeId]
    }
  }
  return null
}

/** Place ids to ask a zone for when the trip has none yet (its hotel, else its first place). */
export function zoneProbe(trip: Pick<Trip, 'hotel' | 'days'>): string | null {
  if (tripZone(trip)) return null
  return trip.hotel?.placeId ?? trip.days.flatMap((d) => d.items).find((it) => it.placeId)?.placeId ?? null
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Redraws the caller when a new zone arrives; the value is only a change counter. */
export function useZones(): number {
  return useSyncExternalStore(subscribe, () => version, () => version)
}
