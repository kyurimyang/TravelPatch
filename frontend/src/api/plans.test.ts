import { beforeEach, describe, expect, it, vi } from 'vitest'

const postJson = vi.fn()
vi.mock('./http', () => ({ postJson: (...args: unknown[]) => postJson(...args) }))

import { buildPlan, clearPlanCache, PLAN_TTL_MS } from './plans'
import type { PlanRequest } from './types'

const req = { day: 'x' } as unknown as PlanRequest

describe('buildPlan cache (2026-11-28: each visit spent ~11 Place Details calls)', () => {
  beforeEach(() => {
    clearPlanCache()
    postJson.mockReset()
  })

  it('asks the server once for the same day within the time limit', async () => {
    postJson.mockResolvedValue({ plan: 1 })
    await buildPlan(req, 0)
    await buildPlan(req, PLAN_TTL_MS - 1)
    expect(postJson).toHaveBeenCalledTimes(1)
  })

  it('asks again after the time limit', async () => {
    postJson.mockResolvedValue({ plan: 1 })
    await buildPlan(req, 0)
    await buildPlan(req, PLAN_TTL_MS)
    expect(postJson).toHaveBeenCalledTimes(2)
  })

  it('does not keep a failure', async () => {
    postJson.mockRejectedValueOnce(new Error('429')).mockResolvedValue({ plan: 1 })
    await expect(buildPlan(req, 0)).rejects.toThrow('429')
    await expect(buildPlan(req, 1)).resolves.toEqual({ plan: 1 })
    expect(postJson).toHaveBeenCalledTimes(2)
  })
})
