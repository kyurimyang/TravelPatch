import { useState } from 'react'
import { Link } from 'react-router'
import { OP_LABEL } from './DiffRow'
import { byTime, changeLine } from '../lib/patchLine'
import type { SavedPatch } from '../lib/patches'
import { usePlaceNames } from '../lib/usePlaceNames'
import type { Trip } from '../store/trip'
import './PatchTabs.css'

const shortDate = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`

// The patches of one trip in the patch book as tabs (2026-12-03), like "이날의 조각": one tab a
// patch, in the order of the trip (day, then when it was stitched), and what it changed right
// under it instead of a list of links to open one by one.
export function PatchTabs({ trip }: { trip: Trip }) {
  const patches = [...trip.patches].sort((a, b) => a.date.localeCompare(b.date) || a.savedAt.localeCompare(b.savedAt))
  const [picked, setPicked] = useState(0)
  const k = Math.min(picked, patches.length - 1)
  const patch: SavedPatch | undefined = patches[k]
  // Stand-ins are called by their new place (ids only in the trip: names for this visit).
  const names = usePlaceNames(
    patch ? patch.changes.flatMap((c) => (c.op === 'substitute' && c.after?.placeId ? [c.after.placeId] : [])) : [],
  )
  if (!patch) return null

  const items = new Map(trip.days.flatMap((d) => d.items).map((it) => [it.id, it]))
  const titleOf = (id: string, added?: string) => items.get(id)?.title ?? added ?? '조각'
  // Same date twice: number them, so two tabs never read the same.
  const label = (p: SavedPatch) => {
    const same = patches.filter((q) => q.date === p.date)
    return same.length > 1 ? `${shortDate(p.date)} · ${same.indexOf(p) + 1}` : shortDate(p.date)
  }

  return (
    <div className="patch-tabs">
      <div className="patch-tabs__tabs" role="tablist" aria-label="덧댄 패치">
        {patches.map((p, i) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            id={`patch-tab-${p.id}`}
            aria-selected={i === k}
            aria-controls={`patch-panel-${trip.id}`}
            onClick={() => setPicked(i)}
          >
            {label(p)}
          </button>
        ))}
      </div>
      <div className="patch-tabs__panel" role="tabpanel" id={`patch-panel-${trip.id}`} aria-labelledby={`patch-tab-${patch.id}`}>
        <p className="patch-tabs__hole">{patch.chips.length ? patch.chips.join(' · ') : '구멍 난 날'}</p>
        <ul className="patch-tabs__changes">
          {byTime(patch.changes).map((c) => (
            <li key={c.itemId}>
              <span className={`patch-tabs__op patch-tabs__op--${c.op}`}>{OP_LABEL[c.op] ?? c.op}</span>
              <span className="patch-tabs__text">
                <b>{titleOf(c.itemId, c.added?.title)}</b>
                <span>{changeLine(c, c.after?.placeId ? names.get(c.after.placeId)?.name : null)}</span>
              </span>
            </li>
          ))}
        </ul>
        <Link className="patch-tabs__more" to={`/trips/${trip.id}/patches/${patch.id}`}>
          이 패치 자세히 보기
        </Link>
      </div>
    </div>
  )
}
