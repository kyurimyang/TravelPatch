import { Link } from 'react-router'
import { OP_LABEL } from './DiffRow'
import { byTime, changeLine } from '../lib/patchLine'
import type { SavedPatch } from '../lib/patches'
import { usePlaceNames } from '../lib/usePlaceNames'
import type { Trip } from '../store/trip'
import './PatchTabs.css'

const shortDate = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`

// The patches of one trip in the patch book (2026-12-07): one fold-out for the whole trip, not
// one per patch. Folded, a single line ("패치 수정 내용 · 4개"); open, every patch in trip order
// (day, then when it was stitched) with what it changed, nothing more to tap. Native
// <details>/<summary>: open/close and keyboard come with the browser, no state here.
export function PatchTabs({ trip }: { trip: Trip }) {
  const patches = [...trip.patches].sort((a, b) => a.date.localeCompare(b.date) || a.savedAt.localeCompare(b.savedAt))
  // Stand-ins are called by their new place (ids only in the trip: names for this visit).
  const names = usePlaceNames(
    patches.flatMap((p) => p.changes.flatMap((c) => (c.op === 'substitute' && c.after?.placeId ? [c.after.placeId] : []))),
  )
  if (patches.length === 0) return null

  const items = new Map(trip.days.flatMap((d) => d.items).map((it) => [it.id, it]))
  const titleOf = (id: string, added?: string) => items.get(id)?.title ?? added ?? '조각'
  // Same date twice: number them, so two rows never read the same.
  const label = (p: SavedPatch) => {
    const same = patches.filter((q) => q.date === p.date)
    return same.length > 1 ? `${shortDate(p.date)} · ${same.indexOf(p) + 1}` : shortDate(p.date)
  }

  return (
    <details className="patch-tabs">
      <summary>
        <span className="patch-tabs__title">패치 수정 내용</span>
        <span className="patch-tabs__count">{patches.length}개</span>
      </summary>
      <div className="patch-tabs__panel">
        {patches.map((p) => (
          <section key={p.id} className="patch-tabs__item" aria-label={`${label(p)} 패치`}>
            <h3>
              <span className="patch-tabs__date">{label(p)}</span>
              <span className="patch-tabs__hole">{p.chips.length ? p.chips.join(' · ') : '구멍 난 날'}</span>
            </h3>
            <ul className="patch-tabs__changes">
              {byTime(p.changes).map((c) => (
                <li key={c.itemId}>
                  <span className={`patch-tabs__op patch-tabs__op--${c.op}`}>{OP_LABEL[c.op] ?? c.op}</span>
                  <span className="patch-tabs__text">
                    <b>{titleOf(c.itemId, c.added?.title)}</b>
                    <span>{changeLine(c, c.after?.placeId ? names.get(c.after.placeId)?.name : null)}</span>
                  </span>
                </li>
              ))}
            </ul>
            <Link className="patch-tabs__more" to={`/trips/${trip.id}/patches/${p.id}`}>
              자세히 · 되돌리기
            </Link>
          </section>
        ))}
      </div>
    </details>
  )
}
