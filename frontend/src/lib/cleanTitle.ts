import type { Trip } from '../store/trip'

// Decoration people type into a pasted plan ("시부야 스카이 ★예약 14:00★"): stars, hearts,
// notes, check marks, emoji. Shown as is they read as noise on every screen (2026-12-11).
const DECOR = /[★☆♥♡❤♪♫♬✨✔✓✅※◆◇■□●○◎▶►◀◁▷♣♠♦☀☁☂☺☻]|\p{Extended_Pictographic}|‍|️/gu

/** The title without decoration symbols; the original when nothing would be left. */
export function cleanTitle(title: string): string {
  const out = title.replace(DECOR, ' ').replace(/\s{2,}/g, ' ').trim()
  return out || title
}

/** Every piece's title cleaned. Applied where trips come in (new, local, account), so every
 *  screen shows the same clean name without each one having to remember. */
export function cleanTrip<T extends Pick<Trip, 'days'>>(trip: T): T {
  if (!trip.days?.some((d) => d.items.some((it) => cleanTitle(it.title) !== it.title))) return trip
  return {
    ...trip,
    days: trip.days.map((d) => ({ ...d, items: d.items.map((it) => ({ ...it, title: cleanTitle(it.title) })) })),
  }
}
