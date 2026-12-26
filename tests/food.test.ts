import { describe, expect, it } from 'vitest'
import { classifyFood, thinFood, type FoodPlace } from '../src/food'
import { withAlong } from '../src/geo'
import { toStops } from '../src/overpass'
import { RIDE_KMH, comingUp, dryStretch, dryText, nextFood } from '../src/reach'
import { kindText } from '../src/stopText'
import type { FoodKind, Stop } from '../src/types'

const M = 1 / 111_320 // degrees of latitude per metre
const none = { malls: [], mallPoints: [], buildings: [] }
const square = (sizeM: number) => {
  const h = (sizeM / 2) * M
  return [
    { lat: -h, lon: -h },
    { lat: -h, lon: h },
    { lat: h, lon: h },
    { lat: h, lon: -h },
    { lat: -h, lon: -h },
  ]
}
const place = (osmId: string, tags: Record<string, string>, northM = 0): FoodPlace => ({
  osmId,
  tags,
  lat: northM * M,
  lon: 0,
})
const kinds = (list: { osmId: string; food: FoodKind }[]) =>
  Object.fromEntries(list.map((entry) => [entry.osmId, entry.food]))

describe('petrol stations', () => {
  it('merges a station with the shop next to it and uses the shop hours', () => {
    const shop = place('n/shop', { shop: 'convenience', name: 'Migrolino', opening_hours: 'Mo-Su 06:00-22:00' }, 60)
    const pumps = place('n/fuel', { amenity: 'fuel', brand: 'Shell', opening_hours: '24/7' })
    expect(classifyFood([shop], [pumps], none)).toMatchObject([
      { osmId: 'n/shop', name: 'Migrolino', food: 'petrol', openingHours: 'Mo-Su 06:00-22:00' },
    ])
  })

  it('does not read 24/7 pumps as a 24/7 shop', () => {
    const station = place('n/1', { amenity: 'fuel', shop: 'convenience', opening_hours: '24/7' })
    expect(classifyFood([], [station], none)).toMatchObject([{ food: 'petrol', openingHours: null }])
  })

  it('drops stations known to have no food and marks the rest unconfirmed', () => {
    const stations = [
      place('n/no', { amenity: 'fuel', shop: 'no' }),
      place('n/garage', { amenity: 'fuel', shop: 'car_repair' }),
      place('n/robot', { amenity: 'fuel', automated: 'yes' }),
      place('n/maybe', { amenity: 'fuel', brand: 'Eni' }),
    ]
    expect(kinds(classifyFood([], stations, none))).toEqual({ 'n/maybe': 'petrol-unconfirmed' })
  })

  it('does not call a supermarket beside the pumps a petrol shop', () => {
    const shop = place('n/coop', { shop: 'supermarket', name: 'Coop' }, 50)
    const result = classifyFood([shop], [place('n/fuel', { amenity: 'fuel', brand: 'Coop' })], none)
    expect(kinds(result)['n/coop']).toBe('big')
  })
})

describe('shop size', () => {
  const migros = place('n/m', { shop: 'supermarket', name: 'Migros' })
  it('uses the chain, and a small building overrides it', () => {
    expect(kinds(classifyFood([migros], [], none))).toEqual({ 'n/m': 'big' })
    expect(kinds(classifyFood([migros], [], { ...none, buildings: [[square(20)]] }))).toEqual({ 'n/m': 'small' })
    expect(kinds(classifyFood([migros], [], { ...none, buildings: [[square(60)]] }))).toEqual({ 'n/m': 'big' })
    expect(kinds(classifyFood([place('n/v', { shop: 'supermarket', name: 'Volg' })], [], none))).toEqual({ 'n/v': 'small' })
  })

  it('makes any shop inside a mall a backup', () => {
    expect(kinds(classifyFood([migros], [], { ...none, malls: [[square(100)]] }))).toEqual({ 'n/m': 'mall' })
  })

  it('leaves out butchers and greengrocers', () => {
    expect(classifyFood([place('n/b', { shop: 'butcher' }), place('n/g', { shop: 'greengrocer' })], [], none)).toEqual([])
  })
})

const stop = (name: string, food: FoodKind, alongKm: number, distFromRouteM: number, openingHours: string | null = null): Stop => ({
  osmId: name, type: 'grocery', name, lat: 0, lon: 0, alongKm, distFromRouteM, openingHours, food,
})
const names = (stops: Stop[]) => stops.map((entry) => entry.name).sort()

describe('thinning the list', () => {
  const day = 'Mo-Su 08:00-19:00'
  const late = 'Mo-Su 06:00-22:00'

  it('keeps the closest of several equal shops', () => {
    expect(names(thinFood([stop('near', 'small', 10, 50, day), stop('far', 'small', 10.5, 400, day)]))).toEqual(['near'])
  })

  it('never drops a late shop for one that closes early or has unknown hours', () => {
    expect(names(thinFood([
      stop('early', 'small', 10, 20, day),
      stop('unknown', 'small', 10, 10),
      stop('late', 'petrol', 10.2, 300, late),
    ]))).toContain('late')
  })

  it('keeps a far shop only where there is nothing closer', () => {
    const far = stop('far', 'small', 10, 2_000, day)
    expect(names(thinFood([far, stop('close', 'small', 15, 50, day)]))).toEqual(['close'])
    expect(names(thinFood([far, stop('close', 'small', 30, 50, day)]))).toEqual(['close', 'far'])
  })

  it('never lets a backup replace a proper shop', () => {
    expect(names(thinFood([stop('mall', 'mall', 10, 10, late), stop('shop', 'small', 10, 200, day)]))).toContain('shop')
  })
})

describe('next food stop', () => {
  const noon = new Date(2026, 5, 17, 12)
  it('skips a nearer backup but still mentions it', () => {
    const stops = [stop('mall', 'mall', 5, 0), stop('shop', 'small', 8, 0)]
    expect(nextFood(stops, 0, noon)).toMatchObject({ main: { name: 'shop' }, backup: { name: 'mall' } })
  })
  it('uses a backup when nothing else is left', () => {
    expect(nextFood([stop('mall', 'mall', 5, 0)], 0, noon)).toMatchObject({ main: { name: 'mall' } })
  })
  it('offers an open backup when every proper shop is closed', () => {
    const stops = [stop('shop', 'small', 5, 0, 'Mo-Su 14:00-18:00'), stop('mall', 'mall', 9, 0)]
    expect(nextFood(stops, 0, noon)).toMatchObject({ main: { name: 'shop' }, backup: { name: 'mall' } })
  })
})

describe('OpenStreetMap results', () => {
  describe('thinning water', () => {
    // 0.01 degrees is about 1.1 km, both along the route and away from it.
    const track = withAlong([{ lat: 0, lon: 0 }, { lat: 0, lon: 0.5 }])
    const tap = (id: string, lon: number, lat: number, tags: Record<string, string> = { amenity: 'drinking_water' }) =>
      ({ type: 'node', id, lat, lon, tags })
    const ids = (list: Parameters<typeof toStops>[1]) => toStops(track, list).stops.map((entry) => entry.osmId.slice(5))

    it('keeps the closest tap in a cluster and the next one further on', () => {
      expect(ids([tap('far', 0.1, 0.003), tap('near', 0.102, 0.0002), tap('next', 0.13, 0.0002)])).toEqual(['near', 'next'])
    })

    it('keeps a tap far off the route only where nothing is closer', () => {
      const far = tap('far', 0.1, 0.018)
      expect(ids([far, tap('near', 0.13, 0.0002)])).toEqual(['near'])
      expect(ids([far, tap('near', 0.3, 0.0002)])).toEqual(['far', 'near'])
    })

    it('keeps confirmed taps that were thinned out as spares, but not unconfirmed ones', () => {
      const found = toStops(track, [
        tap('near', 0.1, 0.0002),
        tap('spare', 0.103, 0.001),
        tap('fountain', 0.102, 0.001, { amenity: 'fountain' }),
      ])
      expect(found.stops.map((entry) => entry.osmId)).toEqual(['node/near'])
      expect(found.spareWater.map((entry) => entry.osmId)).toEqual(['node/spare'])
    })

    it('never replaces a confirmed tap with an unconfirmed fountain', () => {
      const fountain = tap('fountain', 0.1, 0, { amenity: 'fountain' })
      expect(ids([fountain, tap('tap', 0.101, 0.005)])).toEqual(['fountain', 'tap'])
      expect(ids([fountain, tap('tap', 0.101, 0.001)])).toEqual(['tap'])
    })
  })

  it('leaves out water that is not drinkable, private or for farms only', () => {
    const track = withAlong([{ lat: 0, lon: 0 }, { lat: 0, lon: 0.5 }])
    const tags: Record<string, string>[] = [
      { man_made: 'water_tap' },
      { amenity: 'fountain' },
      { amenity: 'drinking_water', access: 'yes' },
      { man_made: 'water_tap', drinking_water: 'no' },
      { amenity: 'water_point', drinking_water: 'no' },
      { amenity: 'fountain', drinking_water: 'no' },
      { amenity: 'drinking_water', access: 'private' },
      { amenity: 'drinking_water', access: 'no' },
      { amenity: 'drinking_water', access: 'agricultural' },
    ]
    const { stops } = toStops(track, tags.map((entry, id) => ({ type: 'node', id, lat: 0, lon: id * 0.05, tags: entry })))
    expect(stops.map((entry) => entry.osmId)).toEqual(['node/0', 'node/1', 'node/2'])
  })

  it('finds a mall whose outline is split over several ways', () => {
    const ring = square(100)
    const track = withAlong([{ lat: 0, lon: -0.01 }, { lat: 0, lon: 0.01 }])
    const { stops } = toStops(track, [
      { type: 'node', id: 1, lat: 0, lon: 0, tags: { shop: 'supermarket', name: 'Migros' } },
      { type: 'node', id: 2, lat: 0, lon: 0.001, tags: { amenity: 'drinking_water' } },
      {
        type: 'relation', id: 3, tags: { shop: 'mall' },
        members: [{ geometry: ring.slice(0, 3) }, { geometry: ring.slice(2).reverse() }],
      },
    ])
    expect(stops.map((entry) => [entry.type, entry.food])).toEqual([['grocery', 'mall'], ['water', undefined]])
  })
})

describe('dry stretch warning', () => {
  const tap = (alongKm: number, distFromRouteM = 0, unconfirmed?: true): Stop => ({
    osmId: `w${alongKm}`, type: 'water', name: 'Tap', lat: 0, lon: 0, alongKm, distFromRouteM,
    ...(unconfirmed ? { unconfirmed } : {}),
  })
  const warn = (taps: Stop[], fromKm: number, finishKm = 100) => {
    const dry = dryStretch(taps, fromKm, finishKm)
    return dry && dryText(dry, taps.find((entry) => entry.alongKm >= fromKm) ?? taps[0]!, fromKm)
  }

  it('warns at the last tap, and shortly before it', () => {
    const taps = [tap(5), tap(7), tap(19), tap(28), tap(37), tap(46)]
    expect(warn(taps, 6)).toBe('Fill up here: last confirmed water for 12 km')
    expect(warn(taps, 4.5)).toBe('Fill up soon: after 2.5 km, no confirmed water for 12 km')
    expect(warn(taps, 3)).toBeNull()
  })

  it('stays quiet when taps are close together', () => {
    expect(warn([tap(5), tap(14), tap(23)], 0, 30)).toBeNull()
  })

  it('does not count an unconfirmed fountain as water', () => {
    expect(warn([tap(5), tap(10, 0, true), tap(17)], 4, 20)).toBe('Fill up here: last confirmed water for 12 km')
  })

  it('adds the detour of the next tap', () => {
    expect(dryStretch([tap(5), tap(14, 2_000)], 4, 20)?.km).toBe(11)
  })

  it('warns when nothing is left before the finish', () => {
    expect(warn([tap(5)], 4, 19)).toBe('Fill up here: last confirmed water until the finish (14 km)')
    expect(dryStretch([], 5, 30)).toEqual({ km: 25, toFinish: true })
    expect(dryStretch([], 25, 30)).toBeNull()
  })
})

describe('after that', () => {
  const noon = new Date(2026, 5, 17, 12)
  const water = (name: string, alongKm: number): Stop => ({
    osmId: name, type: 'water', name, lat: 0, lon: 0, alongKm, distFromRouteM: 0,
  })
  const list = (stops: Stop[], skip: string[] = []) =>
    comingUp(stops, 0, noon, new Set(skip)).map((entry) => entry.name)

  it('shows two of each type in riding order, so water never crowds out food', () => {
    const stops = [
      water('w1', 1), water('w2', 2), water('w3', 3), water('w4', 4), water('w5', 12),
      stop('s1', 'small', 2.5, 0), stop('s2', 'small', 20, 0), stop('s3', 'small', 30, 0),
    ]
    expect(list(stops, ['w1'])).toEqual(['w2', 's1', 'w3', 's2'])
  })

  it('skips shops closed for the rest of today but keeps ones that open later', () => {
    const stops = [
      stop('done', 'small', 1, 0, 'Mo-Su 07:00-11:00'),
      stop('later', 'small', 2, 0, 'Mo-Su 15:00-18:00'),
      stop('open', 'small', 3, 0, 'Mo-Su 08:00-18:00'),
    ]
    expect(list(stops)).toEqual(['later', 'open'])
  })
})

describe('shops closed on arrival', () => {
  const noon = new Date(2026, 5, 17, 12) // a Wednesday
  // Two hours away, so around 14:00.
  const far = RIDE_KMH * 2

  it('skips a shop that is open now but closes before you get there', () => {
    const stops = [
      stop('closing', 'small', far, 0, 'Mo-Su 08:00-13:00'),
      stop('open', 'small', far + 5, 0, 'Mo-Su 08:00-18:00'),
    ]
    expect(nextFood(stops, 0, noon).main?.name).toBe('open')
    expect(nextFood(stops, far - 5, noon).main?.name).toBe('closing')
  })

  it('takes a shop that is closed now but opens before you get there', () => {
    const stops = [
      stop('opening', 'small', far, 0, 'Mo-Su 13:30-18:00'),
      stop('open', 'small', far + 5, 0, 'Mo-Su 08:00-18:00'),
    ]
    expect(nextFood(stops, 0, noon).main?.name).toBe('opening')
  })

  it('keeps unknown hours, and shows the closest shop when all will be closed', () => {
    const closed = stop('closed', 'small', far, 0, 'Mo-Su 08:00-13:00')
    expect(nextFood([closed, stop('unknown', 'small', far + 5, 0)], 0, noon).main?.name).toBe('unknown')
    expect(nextFood([closed, { ...closed, osmId: 'b', name: 'b', alongKm: far + 1 }], 0, noon).main?.name).toBe('closed')
  })
})

it('labels only water that is not confirmed as drinkable', () => {
  const track = withAlong([{ lat: 0, lon: 0 }, { lat: 0, lon: 0.5 }])
  const { stops } = toStops(track, [
    { type: 'node', id: 'tap', lat: 0, lon: 0.1, tags: { amenity: 'drinking_water' } },
    { type: 'node', id: 'safe', lat: 0, lon: 0.2, tags: { amenity: 'fountain', drinking_water: 'yes' } },
    { type: 'node', id: 'unsure', lat: 0, lon: 0.3, tags: { amenity: 'fountain' } },
  ])
  expect(stops.map(kindText)).toEqual([null, null, 'Not confirmed as drinkable'])
})
