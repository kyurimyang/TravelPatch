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

/** Whether Google's name says nothing the user's title does not (QA 2026-12-07: "프라하 천문시계
 *  (Prague Astronomical Clock)" with "프라하 천문 시계" under it, on every row). Spaces, case,
 *  punctuation and a bracketed alias are ignored; close spellings ("구시가지 광장" / "구시가 광장")
 *  count as the same by their shared letter pairs. */
export function sameName(title: string, google: string): boolean {
  const norm = (s: string) =>
    s
      .replace(/\([^)]*\)/g, '')
      .toLowerCase()
      .replace(/[\s\p{P}\p{S}]+/gu, '')
  const a = norm(title)
  const b = norm(google)
  if (!a || !b) return false
  if (a.includes(b) || b.includes(a)) return true
  const pairs = (s: string) => {
    const out: string[] = []
    for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2))
    return out
  }
  const pa = pairs(a)
  const pb = pairs(b)
  if (pa.length === 0 || pb.length === 0) return false
  const left = [...pb]
  let common = 0
  for (const p of pa) {
    const i = left.indexOf(p)
    if (i >= 0) {
      common += 1
      left.splice(i, 1)
    }
  }
  return (2 * common) / (pa.length + pb.length) >= 0.6
}
