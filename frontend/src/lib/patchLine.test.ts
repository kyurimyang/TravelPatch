import { describe, expect, it } from 'vitest'
import { byTime, changeLine } from './patchLine'
import type { PatchChange } from './patches'

const c = (op: PatchChange['op'], before: [number, number] | null, after: [number, number] | null): PatchChange => ({
  itemId: `${op}-${before?.[0] ?? after?.[0]}`,
  op,
  before: before && { start: before[0], end: before[1] },
  after: after && { start: after[0], end: after[1] },
})

describe('patch line', () => {
  it('calls a stand-in by its new place when the name came', () => {
    const sub = c('substitute', [855, 915], [855, 915])
    expect(changeLine(sub, '성 니콜라스 교회')).toBe('성 니콜라스 교회로 · 14:15–15:15')
    expect(changeLine(sub)).toBe('근처 다른 곳으로 · 14:15–15:15')
  })

  it('says a moved piece as before → after', () => {
    expect(changeLine(c('move', [620, 710], [715, 805]))).toBe('10:20–11:50 → 11:55–13:25')
  })

  it('orders changes by the time of the day', () => {
    const late = c('move', [800, 860], [900, 960])
    const early = c('drop', [600, 660], null)
    expect(byTime([late, early]).map((x) => x.itemId)).toEqual([early.itemId, late.itemId])
  })
})
