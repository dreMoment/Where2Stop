import { describe, expect, it } from 'vitest'
import {
  coversSegment,
  directionToStopDeg,
  haversineM,
  nearestOnTrack,
  withAlong,
} from '../src/geo'

describe('route geometry', () => {
  it('measures a known one-degree distance', () => {
    expect(haversineM({ lat: 0, lon: 0 }, { lat: 1, lon: 0 })).toBeCloseTo(111_195, -1)
  })

  it('projects onto the line between sparse GPX samples', () => {
    const track = withAlong([
      { lat: 0, lon: 0 },
      { lat: 0, lon: 1 },
    ])
    const nearest = nearestOnTrack(track, 0.001, 0.5)

    expect(nearest.distM).toBeCloseTo(111.2, 0)
    expect(nearest.alongKm).toBeCloseTo(55.6, 0)
  })

  it('recognizes a mandatory segment that lies between sparse samples', () => {
    const track = [
      { lat: 46, lon: 7 },
      { lat: 46, lon: 7.1 },
    ]
    const segment = [
      { lat: 46.0001, lon: 7.025 },
      { lat: 46.0001, lon: 7.075 },
    ]

    expect(coversSegment(track, segment, 50)).toBe(true)
  })

  it('returns a route-relative direction', () => {
    const track = withAlong([
      { lat: 0, lon: 0 },
      { lat: 1, lon: 0 },
    ])

    const halfwayKm = track.at(-1)!.alongKm / 2
    expect(
      directionToStopDeg({ lat: 0.5, lon: 0.01 }, { track, fromKm: halfwayKm }),
    ).toBeCloseTo(90, 0)
  })
})
