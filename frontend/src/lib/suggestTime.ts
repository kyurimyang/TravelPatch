import type { TripItem } from '../store/trip'

const hasTime = (it: TripItem) => it.start != null && it.end != null && it.end > it.start

// A piece with no usable time starts with a real one filled in (user test 2026-12-03): Safari
// shows a grey sample time in an empty time box, so the box looked filled while "저장" stayed off.
// Right after the piece before (or 09:00 for the first), an hour long, kept inside the day.
const LAST_START = 22 * 60 + 55 // ends by 23:55: a time box cannot say 24:00
export function suggestTime(it: TripItem, prev: TripItem | undefined): { start: number; end: number } {
  if (it.start != null && (it.end == null || it.end <= it.start)) {
    const start = Math.min(it.start, LAST_START)
    return { start, end: start + 60 }
  }
  if (it.start == null && it.end != null) return { start: Math.max(0, it.end - 60), end: it.end }
  const after = prev && hasTime(prev) ? Math.ceil(prev.end! / 5) * 5 : 9 * 60
  const start = Math.min(after, LAST_START)
  return { start, end: start + 60 }
}
