import closedArt from '../assets/patches/hole-closed.svg'
import delayArt from '../assets/patches/hole-delay.svg'
import lateArt from '../assets/patches/hole-late.svg'
import rainArt from '../assets/patches/hole-rain.svg'
import tiredArt from '../assets/patches/hole-tired.svg'
import mendArt from '../assets/patches/patch-mend.svg'

// The hole patch that shows what kind of thing broke the day (patch screen, stitched screen).
const HOLE_ART: Record<string, string> = {
  DELAY: delayArt,
  WEATHER: rainArt,
  CLOSURE: closedArt,
  FATIGUE: tiredArt,
  EXTEND: lateArt,
}

/** Art for an event type; a plain mend for the rest (wait, reservation change, added place). */
export function holeArt(type: string | null | undefined): string {
  return (type && HOLE_ART[type]) || mendArt
}
