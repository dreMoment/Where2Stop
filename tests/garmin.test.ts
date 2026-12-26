import { describe, expect, it } from 'vitest'
import { MAX_STOPS_PER_TYPE, MAX_TRACK_POINTS, packOpening } from '../shared/garmin'
import { buildGarminRoute, diffSent, garminVariants, toSentRoute } from '../src/garmin'
import { trackDistanceKm } from '../src/geo'
import type { Stop, TrackPoint, Variant } from '../src/types'

function stop(over: Partial<Stop>): Stop {
  return { osmId: 'n/1', type: 'water', name: 'Tap', lat: 47, lon: 8, alongKm: 0, distFromRouteM: 0, ...over }
}

function variant(points: TrackPoint[], stops: Stop[], over: Partial<Variant> = {}): Variant {
  return {
    id: '3f2b8c1e-aaaa-bbbb-cccc-000000000000',
    name: 'Route',
    filename: 'r.gpx',
    createdAt: 0,
    points,
    distanceKm: 0,
    stops,
    spareWater: [],
    fetchedAt: 1,
    fetchError: null,
    ...over,
  }
}

const straight: TrackPoint[] = Array.from({ length: 50 }, (_, i) => ({ lat: 47 + i * 0.001, lon: 8 }))

describe('route for the Garmin field', () => {
  it('drops points on a straight road but keeps the true distance', () => {
    const { t } = buildGarminRoute(variant(straight, []))
    expect(t).toHaveLength(6)
    expect(t.slice(0, 3)).toEqual([4_700_000, 800_000, 0])
    expect(t[5]! / 1000).toBeCloseTo(trackDistanceKm(straight), 1)
  })

  it('fits a long winding route', () => {
    const winding = Array.from({ length: 12_000 }, (_, i) => ({
      lat: 46 + i * 0.0001,
      lon: 8 + Math.sin(i / 9) * 0.003,
    }))
    const { t } = buildGarminRoute(variant(winding, []))
    expect(t.length / 3).toBeLessThanOrEqual(MAX_TRACK_POINTS)
    expect(t.at(-1)! / 1000).toBeCloseTo(trackDistanceKm(winding), 0)
  })

  it('adds the opening hours of a shop when they are known', () => {
    const { s } = buildGarminRoute(
      variant(straight, [
        stop({ type: 'grocery', name: 'Volg', alongKm: 1, openingHours: 'Mo-Fr 08:00-18:30; Sa 08:00-16:00; PH off' }),
        stop({ type: 'grocery', name: 'Kiosk', alongKm: 2, openingHours: null }),
      ]),
    )
    expect(s[0]![5]).toEqual([packOpening(0b0111110, 480, 630), packOpening(0b1000000, 480, 480)])
    expect(s[1]).toHaveLength(5)
  })

  it('lists stops in route order with their side, marks unconfirmed water and drops far ones', () => {
    const { s } = buildGarminRoute(
      variant(straight, [
        stop({ type: 'grocery', name: 'Coop', lat: 47.02, lon: 8.003, alongKm: 2.224, distFromRouteM: 228 }),
        stop({ name: 'Fountain', lat: 47.01, lon: 7.998, alongKm: 1.112, distFromRouteM: 152, unconfirmed: true }),
        stop({ name: 'Too far', alongKm: 1, distFromRouteM: 3_001 }),
      ]),
    )
    expect(s).toEqual([
      [1112, 152, 0, -1, 'Fountain?'],
      [2224, 228, 1, 1, 'Coop'],
    ])
  })

  it('includes spare taps, and backups only after the last proper food stop', () => {
    const { s } = buildGarminRoute(
      variant(
        straight,
        [
          stop({ type: 'grocery', name: 'Early mall', food: 'mall', alongKm: 1 }),
          stop({ type: 'grocery', name: 'Bakery', food: 'bakery', alongKm: 2 }),
          stop({ type: 'grocery', name: 'Late petrol', food: 'petrol-unconfirmed', alongKm: 3 }),
        ],
        { spareWater: [stop({ name: 'Spare', alongKm: 4 })] },
      ),
    )
    expect(s.map((x) => x[4])).toEqual(['Bakery', 'Late petrol', 'Spare'])
  })

  it('thins crowded stops to the shortest detours without losing a lonely one', () => {
    const crowded = Array.from({ length: 900 }, (_, i) =>
      stop({ alongKm: i * 0.02, distFromRouteM: i % 10 === 0 ? 5 : 900 }),
    )
    const { s } = buildGarminRoute(
      variant(straight, [...crowded, stop({ name: 'Lonely', alongKm: 90, distFromRouteM: 2_500 })]),
    )
    expect(s.length).toBeLessThanOrEqual(MAX_STOPS_PER_TYPE)
    expect(s.at(-1)![4]).toBe('Lonely')
    expect(s.filter((x) => x[1] === 900)).toEqual([])
  })

  it('sends active routes first and skips ones without stops', () => {
    const a = variant(straight, [], { id: 'a' })
    const b = variant(straight, [], { id: 'b' })
    const c = variant(straight, [], { id: 'c', fetchedAt: null })
    const stages = [{ id: 's', number: 1, name: 'S', activeVariantId: 'b', variants: [a, b, c] }]
    expect(garminVariants({ stages }).map((v) => v.id)).toEqual(['b', 'a'])
  })
})

describe('changes since the last send', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((id) => variant(straight, [], { id, name: id }))
  const sent = [a!, b!].map(toSentRoute)
  const changes = (variants: Variant[]) =>
    diffSent(variants, sent).routes.map((r) => [r.id, r.change])

  it('sees none when nothing changed', () => {
    expect(diffSent([a!, b!], sent).changed).toBe(false)
  })

  it('names new, changed and removed routes', () => {
    expect(changes([{ ...a!, fetchedAt: 2 }, c!])).toEqual([
      ['a', 'changed'],
      ['c', 'new'],
      ['b', 'removed'],
    ])
    expect(changes([a!, { ...b!, name: 'renamed' }])).toEqual([
      ['a', undefined],
      ['b', 'changed'],
    ])
  })

  it('counts a new order as a change', () => {
    expect(diffSent([b!, a!], sent).changed).toBe(true)
  })
})
