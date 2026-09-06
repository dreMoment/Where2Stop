import { beforeEach, describe, expect, it, vi } from 'vitest'
import { consumeStravaReturn, rememberStravaReturn } from '../src/strava'

const values = new Map<string, string>()

beforeEach(() => {
  values.clear()
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  })
})

describe('Strava return state', () => {
  it('round-trips a variant import and consumes the saved values', () => {
    rememberStravaReturn('stage-3', 'variant')

    expect(consumeStravaReturn()).toEqual({ stageId: 'stage-3', kind: 'variant' })
    expect(consumeStravaReturn()).toBeNull()
  })

  it('treats a legacy segment return as a variant import', () => {
    sessionStorage.setItem('strava_return_stage', 'stage-2')
    sessionStorage.setItem('strava_return_kind', 'segment')

    expect(consumeStravaReturn()).toEqual({ stageId: 'stage-2', kind: 'variant' })
  })
})
