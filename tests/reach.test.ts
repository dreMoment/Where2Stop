import { describe, expect, it } from 'vitest'
import { formatReach, nextAheadN, visibleStops } from '../src/reach'
import type { Stop } from '../src/types'

const stops: Stop[] = [
  { osmId: 'w/1', type: 'water', name: 'Old', lat: 0, lon: 0, alongKm: 6, distFromRouteM: 20 },
  { osmId: 'w/2', type: 'water', name: 'Next', lat: 0, lon: 0, alongKm: 10, distFromRouteM: 100 },
  { osmId: 'w/3', type: 'water', name: 'Later', lat: 0, lon: 0, alongKm: 12, distFromRouteM: 50 },
  { osmId: 'g/1', type: 'grocery', name: 'Shop', lat: 0, lon: 0, alongKm: 11, distFromRouteM: 100 },
  { osmId: 'w/4', type: 'water', name: 'Far detour', lat: 0, lon: 0, alongKm: 9, distFromRouteM: 3_001 },
]

describe('ride stop selection', () => {
  it('keeps only the recent lookback and sorts it before stops ahead', () => {
    expect(visibleStops(stops, 'water', 8).map((stop) => stop.name)).toEqual([
      'Old',
      'Next',
      'Later',
    ])
  })

  it('returns only the requested number and type ahead', () => {
    expect(nextAheadN(stops, 'water', 8, 1).map((stop) => stop.name)).toEqual(['Next'])
  })

  it('ranks stops by distance to reach, so a long detour comes after a closer stop further on', () => {
    const shore: Stop[] = [
      { osmId: 'w/a', type: 'water', name: 'Up the hill', lat: 0, lon: 0, alongKm: 20.3, distFromRouteM: 1_500 },
      { osmId: 'w/b', type: 'water', name: 'By the road', lat: 0, lon: 0, alongKm: 20.9, distFromRouteM: 100 },
      { osmId: 'w/c', type: 'water', name: 'Behind, far', lat: 0, lon: 0, alongKm: 19.5, distFromRouteM: 2_000 },
      { osmId: 'w/d', type: 'water', name: 'Behind, near', lat: 0, lon: 0, alongKm: 18, distFromRouteM: 0 },
    ]
    expect(nextAheadN(shore, 'water', 20, 1).map((stop) => stop.name)).toEqual(['By the road'])
    expect(visibleStops(shore, 'water', 20).map((stop) => stop.name)).toEqual([
      'Behind, near',
      'Behind, far',
      'By the road',
      'Up the hill',
    ])
  })

  it('includes along-route travel and detour distance in reach labels', () => {
    expect(formatReach(stops[1]!, 8)).toMatchObject({
      main: '2.1 km',
      detail: '2 km ahead along route',
      back: false,
    })
  })
})
