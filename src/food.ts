import { haversineM } from './geo'
import { openingState } from './hours'
import { thinStops } from './thin'
import type { FoodKind, Stop } from './types'

type LatLon = { lat: number; lon: number }

/** An OpenStreetMap object reduced to what the food rules need. */
export type FoodPlace = LatLon & {
  osmId: string
  tags: Record<string, string>
}

/** Closed outlines (one per ring) of a mall or building. */
export type Outline = LatLon[][]

export type FoodContext = {
  /** Outlines of malls and department stores. */
  malls: Outline[]
  /** Malls mapped only as a point. */
  mallPoints: LatLon[]
  /** Outlines of the buildings around big-chain supermarkets. */
  buildings: Outline[]
}

export type FoodCandidate = {
  osmId: string
  lat: number
  lon: number
  name: string
  food: FoodKind
  openingHours: string | null
}

/** Shop chains that run petrol station shops in Switzerland. */
const PETROL_SHOP_CHAIN =
  /\b(coop pronto|migrolino|avec|spar express|socar|eni|agip|bp|shell|tamoil|avia|agrola|migrol|topshop|top shop|piccadilly|ruedi r[üu]ssel)\b/i
/** Names on the petrol station itself that only exist where there is a shop. */
const SHOP_IN_NAME = /\b(coop pronto|migrolino|avec|spar express|shop)\b/i
/** Chains whose normal store is a full-size supermarket. */
const BIG_CHAIN = /^(migros|coop|aldi|lidl|landi)\b/i
const NOT_BIG = /^(coop pronto|coop to go|migrolino)\b/i
const DEPARTMENT_STORE = /^(coop city|manor|globus)\b/i

const PETROL_CHAIN_SHOP_M = 100
const PETROL_ANY_SHOP_M = 35
const MALL_POINT_M = 40
/** A building this small can't hold a full-size supermarket. */
const SMALL_BUILDING_M2 = 600

/** Best first: quick stops, then big shops, then bakeries, then backups. */
const RANK: Record<FoodKind, number> = {
  petrol: 0,
  small: 0,
  big: 1,
  bakery: 2,
  mall: 3,
  'petrol-unconfirmed': 4,
}

/** Never worth a longer detour than this, even with nothing else around. */
const MAX_DETOUR_M: Record<FoodKind, number> = {
  petrol: 3000,
  small: 3000,
  big: 3000,
  bakery: 1000,
  mall: 1500,
  'petrol-unconfirmed': 500,
}

/** Only for emergencies: slow to get in and out of, or maybe no food at all. */
export function isBackup(stop: Pick<Stop, 'food'>): boolean {
  return stop.food === 'mall' || stop.food === 'petrol-unconfirmed'
}

/** Drawn as a white pin: a backup food stop, or water not confirmed as drinkable. */
export function isDoubtful(stop: Pick<Stop, 'food' | 'unconfirmed'>): boolean {
  return isBackup(stop) || stop.unconfirmed === true
}

function label(tags: Record<string, string>): string {
  return tags.name || tags.brand || tags.operator || ''
}

/** Even-odd test over all rings, so holes and multi-part outlines work. */
export function insideOutline(point: LatLon, outline: Outline): boolean {
  let inside = false
  for (const ring of outline) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!
      const b = ring[(i + 1) % ring.length]!
      if (
        a.lat > point.lat !== b.lat > point.lat &&
        point.lon < ((b.lon - a.lon) * (point.lat - a.lat)) / (b.lat - a.lat) + a.lon
      ) {
        inside = !inside
      }
    }
  }
  return inside
}

export function outlineAreaM2(outline: Outline): number {
  let total = 0
  for (const ring of outline) {
    if (ring.length < 3) continue
    const kx = 111_320 * Math.cos((ring[0]!.lat * Math.PI) / 180)
    let sum = 0
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!
      const b = ring[(i + 1) % ring.length]!
      // Relative to the first corner, to keep the numbers small and exact.
      const ax = (a.lon - ring[0]!.lon) * kx
      const ay = (a.lat - ring[0]!.lat) * 111_320
      const bx = (b.lon - ring[0]!.lon) * kx
      const by = (b.lat - ring[0]!.lat) * 111_320
      sum += ax * by - bx * ay
    }
    total += Math.abs(sum / 2)
  }
  return total
}

function isPetrolShopFor(shop: FoodPlace, station: FoodPlace): boolean {
  const distM = haversineM(shop, station)
  if (PETROL_SHOP_CHAIN.test(label(shop.tags))) return distM <= PETROL_CHAIN_SHOP_M
  const small = shop.tags.shop === 'convenience' || shop.tags.shop === 'kiosk'
  return small && distM <= PETROL_ANY_SHOP_M
}

function shopKind(place: FoodPlace, context: FoodContext): FoodKind | null {
  const { shop } = place.tags
  if (!shop || !/^(supermarket|convenience|grocery|general|bakery)$/.test(shop)) return null
  const name = label(place.tags)
  if (
    DEPARTMENT_STORE.test(name) ||
    context.malls.some((mall) => insideOutline(place, mall)) ||
    context.mallPoints.some((mall) => haversineM(place, mall) <= MALL_POINT_M)
  ) {
    return 'mall'
  }
  if (shop === 'bakery') return 'bakery'
  if (!BIG_CHAIN.test(name) || NOT_BIG.test(name)) return 'small'
  // The footprint only ever proves "small": a big one may be a mixed-use block.
  const building = context.buildings.find((outline) => insideOutline(place, outline))
  return building && outlineAreaM2(building) < SMALL_BUILDING_M2 ? 'small' : 'big'
}

/** "24/7" on a petrol station is usually the pumps, so it says nothing about the shop. */
function stationShopHours(tags: Record<string, string>): string | null {
  const hours = tags.opening_hours?.trim()
  return hours && !/24\/7/.test(hours) ? hours : null
}

const DEFAULT_NAME: Record<FoodKind, string> = {
  petrol: 'Petrol station shop',
  small: 'Shop',
  big: 'Supermarket',
  bakery: 'Bakery',
  mall: 'Shop in a mall',
  'petrol-unconfirmed': 'Petrol station',
}

/** Turn raw shops and petrol stations into food stops, each with its kind. */
export function classifyFood(
  shops: FoodPlace[],
  stations: FoodPlace[],
  context: FoodContext,
): FoodCandidate[] {
  const out: FoodCandidate[] = []
  const petrolShops = new Map<string, FoodPlace>()

  for (const station of stations) {
    const { tags } = station
    const attached = shops
      .filter((shop) => isPetrolShopFor(shop, station))
      .sort((a, b) => haversineM(a, station) - haversineM(b, station))[0]
    if (attached) {
      petrolShops.set(attached.osmId, station)
      continue
    }
    const hasShop =
      /^(yes|convenience|kiosk|supermarket)$/.test(tags.shop ?? '') || SHOP_IN_NAME.test(label(tags))
    // Any other shop value (no, car_repair, …) means there is no food to buy.
    if (!hasShop && (tags.shop || tags.automated === 'yes')) continue
    const food = hasShop ? 'petrol' : 'petrol-unconfirmed'
    out.push({
      osmId: station.osmId,
      lat: station.lat,
      lon: station.lon,
      name: label(tags) || DEFAULT_NAME[food],
      food,
      openingHours: hasShop ? stationShopHours(tags) : null,
    })
  }

  for (const shop of shops) {
    const station = petrolShops.get(shop.osmId)
    const food = station ? 'petrol' : shopKind(shop, context)
    if (!food) continue
    out.push({
      osmId: shop.osmId,
      lat: shop.lat,
      lon: shop.lon,
      name: label(shop.tags) || (station && label(station.tags)) || DEFAULT_NAME[food],
      food,
      openingHours: shop.tags.opening_hours?.trim() || null,
    })
  }
  return out
}

/** Which of the 168 hours of a week the hours text confirms as open. */
function openHours(text: string | null | undefined): boolean[] {
  const week: boolean[] = []
  for (let hour = 0; hour < 7 * 24; hour++) {
    // Any week will do; half past avoids sitting exactly on an opening time.
    const at = new Date(2026, 5, 1 + Math.floor(hour / 24), hour % 24, 30)
    week.push(openingState(text, at).status === 'open')
  }
  return week
}

/**
 * Cut the food list down to stops a racer would really use. A stop is replaced
 * only by one that is open whenever this one is known to be, so a late shop is
 * never dropped in favour of one that closes early.
 */
export function thinFood(stops: Stop[]): Stop[] {
  const cache = new Map<string, boolean[]>()
  const hoursOf = (stop: Stop): boolean[] => {
    const key = stop.openingHours ?? ''
    let hours = cache.get(key)
    if (!hours) cache.set(key, (hours = openHours(key)))
    return hours
  }
  return thinStops(
    stops.filter((stop) => stop.distFromRouteM <= MAX_DETOUR_M[stop.food ?? 'small']),
    (stop) => RANK[stop.food ?? 'small'],
    (better, stop) => {
      const betterHours = hoursOf(better)
      return hoursOf(stop).every((open, hour) => !open || betterHours[hour])
    },
  )
}
