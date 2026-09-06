import { describe, expect, it } from 'vitest'
import {
  DEFAULT_STAGE_COUNT,
  MAX_STAGE_COUNT,
  collectedStravaRouteIds,
  emptyRace,
  normalizeRace,
  resizeRace,
} from '../src/race'

const points = [
  { lat: 46, lon: 7 },
  { lat: 46.1, lon: 7.1 },
]

describe('race data normalization', () => {
  it('creates a five-stage race by default', () => {
    expect(emptyRace().stages.map((stage) => stage.number)).toEqual([1, 2, 3, 4, 5])
    expect(emptyRace().stages).toHaveLength(DEFAULT_STAGE_COUNT)
  })

  it('preserves a valid persisted stage count and repairs an invalid active variant', () => {
    const race = normalizeRace({
      stages: [
        {
          id: 'stage-1',
          number: 1,
          name: 'First',
          activeVariantId: 'missing',
          variants: [
            {
              id: 'v1',
              name: 'Main',
              filename: 'main.gpx',
              points,
              stops: 'corrupt',
              stravaRouteId: '123',
            },
          ],
          segments: [],
        },
      ],
    })

    expect(race.stages).toHaveLength(1)
    expect(race.stages[0]).toMatchObject({ name: 'First', activeVariantId: 'v1' })
    expect(race.stages[0]!.variants[0]).toMatchObject({
      stops: [],
      fetchedAt: null,
      fetchError: null,
    })
  })

  it('drops unusable tracks and legacy segments, and collects route ids from variants only', () => {
    const race = normalizeRace({
      stages: [
        {
          number: 1,
          variants: [
            { id: 'bad', points: [{ lat: 200, lon: 7 }] },
            { id: 'variant', points, stravaRouteId: 'route-1' },
          ],
          segments: [{ id: 'segment', points, stravaRouteId: 'route-2' }],
        },
      ],
    })

    expect(race.stages[0]!.variants).toHaveLength(1)
    expect(race.stages[0]).not.toHaveProperty('segments')
    expect(collectedStravaRouteIds(race)).toEqual(new Set(['route-1']))
  })

  it('falls back to the default for missing or empty stages and bounds oversized data', () => {
    expect(normalizeRace(undefined).stages).toHaveLength(DEFAULT_STAGE_COUNT)
    expect(normalizeRace({ stages: [] }).stages).toHaveLength(DEFAULT_STAGE_COUNT)
    expect(
      normalizeRace({
        stages: Array.from({ length: MAX_STAGE_COUNT + 5 }, (_, index) => ({
          number: index + 1,
        })),
      }).stages,
    ).toHaveLength(MAX_STAGE_COUNT)
  })

  it('resizes stages without replacing retained stage data', () => {
    const original = emptyRace(2)
    original.stages[0]!.name = 'The Grand Depart'
    original.stages[0]!.variants.push({
      id: 'v1',
      name: 'Main',
      filename: 'main.gpx',
      createdAt: 1,
      points,
      distanceKm: 10,
      stops: [],
      fetchedAt: null,
      fetchError: null,
    })

    const expanded = resizeRace(original, 4)
    expect(expanded.stages.slice(0, 2)).toEqual(original.stages)
    expect(expanded.stages.map((stage) => [stage.number, stage.name])).toEqual([
      [1, 'The Grand Depart'],
      [2, 'Stage 2'],
      [3, 'Stage 3'],
      [4, 'Stage 4'],
    ])

    const shrunk = resizeRace(expanded, 1)
    expect(shrunk.stages).toEqual([original.stages[0]])
    expect(() => resizeRace(original, 0)).toThrow(RangeError)
    expect(() => resizeRace(original, MAX_STAGE_COUNT + 1)).toThrow(RangeError)
  })
})
