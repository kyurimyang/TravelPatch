import { describe, expect, it } from 'vitest'
import { restoreBlockedReason } from './restoreWhy'

const titles = new Map([
  ['sky', '시부야 스카이'],
  ['omotesando', '오모테산도'],
])

describe('restoreBlockedReason', () => {
  it('names a booking in the way, with its time', () => {
    const line = restoreBlockedReason(
      { blockers: [{ kind: 'reservations_clash', activity_id: 'sky', blocking_time: 1020 }], relaxations: [] },
      'omotesando',
      titles,
    )
    expect(line).toContain('시부야 스카이')
    expect(line).toContain('17:00')
  })

  it('leaves the name out when the blocker is the piece itself', () => {
    const line = restoreBlockedReason(
      { blockers: [{ kind: 'out_of_reach', activity_id: 'omotesando', blocking_time: 900 }], relaxations: [] },
      'omotesando',
      titles,
    )
    expect(line).toBe('15:00까지 들를 시간이 남지 않아요')
  })

  it('falls back to the must that stands in the way', () => {
    const line = restoreBlockedReason(
      { blockers: [], relaxations: [{ activity_id: 'sky', preservation_rate: 0.8 }] },
      'omotesando',
      titles,
    )
    expect(line).toBe('‘꼭’으로 고른 시부야 스카이를 지키면 넣을 자리가 없어요')
  })

  it('claims nothing when the engine found no single cause', () => {
    expect(restoreBlockedReason({ blockers: [], relaxations: [] }, 'omotesando', titles)).toBeNull()
  })
})
