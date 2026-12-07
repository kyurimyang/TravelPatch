import { getJson, postJson } from './http'
import type { PlaceSearchResponse } from './types'
import { rememberZones } from '../lib/zones'

/** `near` = the hotel's place_id: hits near it come first and far ones are flagged. */
export function searchPlaces(q: string, city?: string, near?: string): Promise<PlaceSearchResponse> {
  return getJson<PlaceSearchResponse>('/places/search', { q, city, near })
}

export type PlaceName = { name: string; address?: string | null; time_zone?: string | null }

// Names by place id, for this visit only (decision 2026-12-02): the trip keeps ids, never
// Google's names (terms), so the day list asks for them when shown. Held in memory, never in
// storage: gone on reload, asked again then.
const known = new Map<string, PlaceName | null>()

/** Names for `ids`, from memory when asked before; one request for the rest. A failed request
 *  or an id Google does not answer leaves that id out, and the screen keeps its fallback. */
export async function placeNames(ids: readonly string[]): Promise<Map<string, PlaceName>> {
  const wanted = [...new Set(ids.filter(Boolean))]
  const missing = wanted.filter((id) => !known.has(id)).slice(0, 20)
  if (missing.length > 0) {
    try {
      const res = await postJson<{ names: Record<string, PlaceName> }>('/places/names', { ids: missing })
      for (const id of missing) known.set(id, res.names[id] ?? null)
      rememberZones(Object.fromEntries(Object.entries(res.names).map(([id, n]) => [id, n.time_zone])))
    } catch {
      // No names this time (offline, quota): the rows show the user's own words.
    }
  }
  const out = new Map<string, PlaceName>()
  for (const id of wanted) {
    const n = known.get(id)
    if (n) out.set(id, n)
  }
  return out
}
