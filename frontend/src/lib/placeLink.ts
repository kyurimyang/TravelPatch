import type { TripItem } from '../store/trip'

// Where a piece happens, in the user's own words, with a way to get there (2026-11-28: the day
// list showed "아침 식사 · 식사" with no place, so the traveler could not tell where to go).
// Only the user's words are stored; Google's name is not (terms, decision 2026-11-16), so the
// link carries the place_id and Google Maps shows its own name and the route.

/** The place as the user wrote or searched it, or null when it would only repeat the title. */
export function placeLabel(item: Pick<TripItem, 'title' | 'placeQuery'>): string | null {
  const q = item.placeQuery?.trim()
  if (!q) return null
  const squash = (s: string) => s.replace(/\s+/g, '').toLowerCase()
  return squash(item.title) === squash(q) ? null : q
}

/** A Google Maps link for the picked place, or null when no place is picked yet. */
export function mapsUrl(item: Pick<TripItem, 'title' | 'placeQuery' | 'placeId'>): string | null {
  if (!item.placeId) return null
  const query = item.placeQuery?.trim() || item.title
  const params = new URLSearchParams({ api: '1', query, query_place_id: item.placeId })
  return `https://www.google.com/maps/search/?${params.toString()}`
}
