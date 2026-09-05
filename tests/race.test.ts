import { describe, expect, it } from 'vitest'
import { collectedStravaRouteIds, emptyRace, normalizeRace } from '../src/race'

const points = [
  { lat: 46, lon: 7 },
  { lat: 46.1, lon: 7.1 },
]

describe('race data normalization', () => {
  it('creates the configured five-stage race', () => {
    expect(emptyRace().stages.map((stage) => stage.number)).toEqual([1, 2, 3, 4, 5])
  })

  it('migrates missing stages and repairs an invalid active variant', () => {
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

    expect(race.stages).toHaveLength(5)
    expect(race.stages[0]).toMatchObject({ name: 'First', activeVariantId: 'v1' })
    expect(race.stages[0]!.variants[0]).toMatchObject({
      stops: [],
      fetchedAt: null,
      fetchError: null,
    })
  })

  it('drops records with unusable tracks and collects imported route ids', () => {
    const race = normalizeRace({
      stages: [
        {
          number: 1,
          variants: [{ id: 'bad', points: [{ lat: 200, lon: 7 }] }],
          segments: [{ id: 'segment', points, stravaRouteId: 'route-2' }],
        },
      ],
    })

    expect(race.stages[0]!.variants).toEqual([])
    expect(collectedStravaRouteIds(race)).toEqual(new Set(['route-2']))
  })
})
