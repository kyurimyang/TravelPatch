import type { PatchChange } from './patches'
import { josaFor } from './josa'
import { formatSlot } from './time'

/** One line for a stitched change: what happened to the piece and when. `newName` = the Google
 *  name of a stand-in, fetched for this visit (lib/usePlaceNames); without it a stand-in is
 *  "근처 다른 곳". Shared by the patch page and the patch book (2026-12-03). */
export function changeLine(c: PatchChange, newName?: string | null): string {
  if (c.op === 'drop') return c.before ? `${formatSlot(c.before.start, c.before.end)} · 이날은 뺐어요` : '이날은 뺐어요'
  if (c.op === 'add') return c.after ? `새로 넣었어요 · ${formatSlot(c.after.start, c.after.end)}` : '새로 넣었어요'
  if (c.op === 'substitute') {
    const to = newName ? `${newName}${josaFor(newName, '으로/로')}` : '근처 다른 곳으로'
    return c.after ? `${to} · ${formatSlot(c.after.start, c.after.end)}` : to
  }
  if (c.before && c.after) {
    return `${formatSlot(c.before.start, c.before.end)} → ${formatSlot(c.after.start, c.after.end)}`
  }
  return c.after ? formatSlot(c.after.start, c.after.end) : ''
}

/** Changes in the order of the day (by their new start, else the old one). */
export function byTime(changes: readonly PatchChange[]): PatchChange[] {
  return [...changes].sort(
    (a, b) => (a.after?.start ?? a.before?.start ?? 0) - (b.after?.start ?? b.before?.start ?? 0),
  )
}
