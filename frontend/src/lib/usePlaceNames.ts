import { useEffect, useState } from 'react'
import { placeNames, type PlaceName } from '../api/places'

/** Google names of `ids`, filled in when they arrive (api/places: per visit, never stored).
 *  Empty until then; the caller shows its fallback meanwhile. */
export function usePlaceNames(ids: readonly string[]): Map<string, PlaceName> {
  const key = [...new Set(ids.filter(Boolean))].sort().join('|')
  const [names, setNames] = useState<Map<string, PlaceName>>(new Map())
  useEffect(() => {
    if (!key) return
    let cancelled = false
    placeNames(key.split('|')).then((m) => !cancelled && setNames(m))
    return () => {
      cancelled = true
    }
  }, [key])
  return names
}
