import { describe, expect, it } from 'vitest'
import {
  directionToStopDeg,
  haversineM,
  nearestOnTrack,
  sampleRouteArrows,
  withAlong,
} from '../src/geo'
import type { TrackPoint } from '../src/types'

function line(n: number, stepLat = 0.01): TrackPoint[] {
  return Array.from({ length: n }, (_, i) => ({ lat: 48 + i * stepLat, lon: 2 }))
}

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

  it('samples no arrows on a tiny track', () => {
    expect(sampleRouteArrows(line(2, 0.0001))).toEqual([])
  })

  it('samples arrows pointing along northbound travel', () => {
    const samples = sampleRouteArrows(line(3, 0.005))
    expect(samples.length).toBeGreaterThanOrEqual(2)
    for (const s of samples) {
      expect(s.bearing > 350 || s.bearing < 10).toBe(true)
    }
  })

  it('samples arrows pointing south on a southbound track', () => {
    const samples = sampleRouteArrows(line(12, -0.01))
    expect(samples.length).toBeGreaterThan(0)
    for (const s of samples) {
      expect(s.bearing).toBeGreaterThan(170)
      expect(s.bearing).toBeLessThan(190)
    }
  })
})
