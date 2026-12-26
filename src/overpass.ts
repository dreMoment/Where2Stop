import {
  chunkBboxes,
  downsample,
  nearestOnTrack,
  trackDistanceKm,
  withAlong,
  type BBox,
} from './geo'
import { classifyFood, thinFood, type FoodPlace, type Outline } from './food'
import { thinStops } from './thin'
import type { Stop, TrackPoint } from './types'

const OVERPASS_ENDPOINTS = [
  'https://overpass.osm.ch/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
]

const STOP_MAX_M = 3000
const OVERPASS_TIMEOUT_MS = 65_000
const OSM_MAP_TIMEOUT_MS = 30_000

type LatLon = { lat: number; lon: number }

export type OsmEl = {
  type: string
  id: number | string
  lat?: number
  lon?: number
  center?: LatLon
  bounds?: { minlat: number; minlon: number; maxlat: number; maxlon: number }
  tags?: Record<string, string>
  /** Outline of a way. */
  geometry?: LatLon[]
  /** Outline parts of a relation. */
  members?: Array<{ role?: string; geometry?: LatLon[] }>
}

const FOOD_SHOPS = 'supermarket|convenience|grocery|general|bakery|kiosk'
const MALLS = 'mall|department_store'
const BIG_CHAINS = 'migros|coop|aldi|lidl|landi'

function queryForBox(box: BBox): string {
  const bb = `${box.s},${box.w},${box.n},${box.e}`
  return `[out:json][timeout:60];
(
  nwr["amenity"="drinking_water"](${bb});
  nwr["amenity"="water_point"](${bb});
  nwr["man_made"="water_tap"](${bb});
  node["amenity"="fountain"]["drinking_water"!="no"](${bb});
  nwr["shop"~"^(${FOOD_SHOPS})$"](${bb});
  nwr["amenity"="fuel"](${bb});
);
out center tags;
nwr["shop"~"^(${MALLS})$"](${bb});
out tags geom;
nwr["shop"~"^(supermarket|convenience)$"]["name"~"^(${BIG_CHAINS})",i](${bb})->.big;
way["building"]["building"!="roof"](around.big:45);
out tags geom;`
}

/** Water a rider may drink: not marked undrinkable, private or for farm use only. */
function isWater(tags: Record<string, string>): boolean {
  if (tags.drinking_water === 'no') return false
  if (/^(private|no|agricultural)$/.test(tags.access ?? '')) return false
  return (
    tags.amenity === 'drinking_water' ||
    tags.amenity === 'water_point' ||
    tags.amenity === 'fountain' ||
    tags['man_made'] === 'water_tap'
  )
}

/** OpenStreetMap says it is drinkable. A plain fountain or tap may not be. */
function isConfirmedDrinkable(tags: Record<string, string>): boolean {
  return (
    tags.drinking_water === 'yes' ||
    tags.amenity === 'drinking_water' ||
    tags.amenity === 'water_point' ||
    /^(drinking|bubbler|bottle_refill)$/.test(tags.fountain ?? '')
  )
}

function waterName(tags: Record<string, string>): string {
  const named = tags.name || tags.brand || tags.operator
  if (named) return named
  if (tags.amenity === 'fountain') return 'Fountain'
  if (tags.amenity === 'water_point') return 'Water point'
  if (tags['man_made'] === 'water_tap') return 'Water tap'
  return 'Drinking water'
}

function outlineOf(el: OsmEl): Outline | null {
  if (el.geometry && el.geometry.length >= 3) return [el.geometry]
  // A relation's outline can be split over several ways, so join them end to end.
  const rings = joinRings((el.members ?? []).flatMap((m) => (m.geometry?.length ? [m.geometry] : [])))
  return rings.length > 0 ? rings : null
}

function joinRings(parts: LatLon[][]): Outline {
  const same = (a: LatLon, b: LatLon) => a.lat === b.lat && a.lon === b.lon
  const left = [...parts]
  const rings: Outline = []
  while (left.length > 0) {
    const ring = [...left.shift()!]
    while (!same(ring[0]!, ring[ring.length - 1]!)) {
      const end = ring[ring.length - 1]!
      const at = left.findIndex((p) => same(p[0]!, end) || same(p[p.length - 1]!, end))
      if (at < 0) break
      const part = left.splice(at, 1)[0]!
      ring.push(...(same(part[0]!, end) ? part : [...part].reverse()).slice(1))
    }
    if (ring.length >= 3) rings.push(ring)
  }
  return rings
}

function positionOf(el: OsmEl): LatLon | null {
  if (el.lat != null && el.lon != null) return { lat: el.lat, lon: el.lon }
  if (el.center) return el.center
  if (el.bounds) {
    return {
      lat: (el.bounds.minlat + el.bounds.maxlat) / 2,
      lon: (el.bounds.minlon + el.bounds.maxlon) / 2,
    }
  }
  return null
}

export type FoundStops = { stops: Stop[]; spareWater: Stop[] }

export function toStops(track: ReturnType<typeof withAlong>, elements: OsmEl[]): FoundStops {
  // The same object can come back from two search boxes, or once with a centre
  // and once with an outline.
  const byId = new Map<string, OsmEl>()
  for (const el of elements) {
    const osmId = `${el.type}/${el.id}`
    byId.set(osmId, { ...byId.get(osmId), ...el })
  }

  const water: Stop[] = []
  const shops: FoodPlace[] = []
  const stations: FoodPlace[] = []
  const malls: Outline[] = []
  const mallPoints: LatLon[] = []
  const buildings: Outline[] = []
  const place = (at: LatLon) => {
    const snap = nearestOnTrack(track, at.lat, at.lon)
    return { alongKm: snap.alongKm, distFromRouteM: Math.round(snap.distM) }
  }

  for (const [osmId, el] of byId) {
    const tags = el.tags ?? {}
    const at = positionOf(el)
    const outline = outlineOf(el)
    if (tags.shop === 'mall' || tags.shop === 'department_store') {
      if (outline) malls.push(outline)
      else if (at) mallPoints.push(at)
    } else if (tags.building && outline) {
      buildings.push(outline)
    }
    if (!at) continue
    if (tags.amenity === 'fuel') stations.push({ osmId, ...at, tags })
    else if (isWater(tags)) {
      const where = place(at)
      if (where.distFromRouteM > STOP_MAX_M) continue
      water.push({
        osmId,
        type: 'water',
        name: waterName(tags),
        ...at,
        ...where,
        openingHours: null,
        ...(isConfirmedDrinkable(tags) ? {} : { unconfirmed: true as const }),
      })
    } else if (tags.shop) shops.push({ osmId, ...at, tags })
  }

  const food = classifyFood(shops, stations, { malls, mallPoints, buildings }).map(
    (entry): Stop => ({ ...entry, type: 'grocery', ...place(entry) }),
  )
  const bestWater = new Set(thinStops(water, (stop) => (stop.unconfirmed ? 1 : 0)))
  const byRoute = (a: Stop, b: Stop) => a.alongKm - b.alongKm
  return {
    stops: [...bestWater, ...thinFood(food)].sort(byRoute),
    spareWater: water.filter((stop) => !stop.unconfirmed && !bestWater.has(stop)).sort(byRoute),
  }
}

async function postOverpass(query: string): Promise<OsmEl[]> {
  let lastError: Error | null = null
  for (const url of OVERPASS_ENDPOINTS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetchWithTimeout(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
          body: `data=${encodeURIComponent(query)}`,
        }, OVERPASS_TIMEOUT_MS)
        if (res.status === 429 || res.status === 502 || res.status === 504) {
          lastError = new Error(`Overpass busy (${res.status})`)
          await sleep(800 * (attempt + 1))
          continue
        }
        if (!res.ok) {
          lastError = new Error(`Overpass HTTP ${res.status}`)
          break
        }
        const json = (await res.json()) as { elements?: OsmEl[] }
        return json.elements ?? []
      } catch (err) {
        lastError = err instanceof Error ? err : new Error('Network error')
      }
    }
  }
  throw lastError ?? new Error('Overpass request failed')
}

async function fetchViaOverpass(
  track: ReturnType<typeof withAlong>,
  onProgress?: (done: number, total: number) => void,
): Promise<FoundStops> {
  const boxes = chunkBboxes(track, 22, 3200)
  const elements: OsmEl[] = []
  onProgress?.(0, boxes.length)
  for (let i = 0; i < boxes.length; i++) {
    elements.push(...(await postOverpass(queryForBox(boxes[i]!))))
    onProgress?.(i + 1, boxes.length)
    if (i < boxes.length - 1) await sleep(400)
  }
  return toStops(track, elements)
}

function tagsFromOsmXml(el: Element): Record<string, string> {
  const tags: Record<string, string> = {}
  el.querySelectorAll('tag').forEach((tag) => {
    const k = tag.getAttribute('k')
    const v = tag.getAttribute('v')
    if (k && v) tags[k] = v
  })
  return tags
}

async function fetchViaOsmMap(
  track: ReturnType<typeof withAlong>,
  onProgress?: (done: number, total: number) => void,
): Promise<FoundStops> {
  const boxes = chunkBboxes(track, 1.2, 3000)
  const elements: OsmEl[] = []
  onProgress?.(0, boxes.length)
  for (let i = 0; i < boxes.length; i++) {
    const box = boxes[i]!
    const url = `https://api.openstreetmap.org/api/0.6/map?bbox=${box.w},${box.s},${box.e},${box.n}`
    const res = await fetchWithTimeout(url, undefined, OSM_MAP_TIMEOUT_MS)
    if (!res.ok) throw new Error(`OSM map HTTP ${res.status}`)
    const xml = await res.text()
    const doc = new DOMParser().parseFromString(xml, 'application/xml')
    if (doc.querySelector('parsererror')) throw new Error('OSM map returned invalid XML')
    const nodes = new Map<string, { lat: number; lon: number }>()
    doc.querySelectorAll('node').forEach((node) => {
      const id = node.getAttribute('id')
      const lat = Number(node.getAttribute('lat'))
      const lon = Number(node.getAttribute('lon'))
      if (!id || !Number.isFinite(lat) || !Number.isFinite(lon)) return
      nodes.set(id, { lat, lon })
      elements.push({
        type: 'node',
        id,
        lat,
        lon,
        tags: tagsFromOsmXml(node),
      })
    })
    doc.querySelectorAll('way').forEach((way) => {
      const id = way.getAttribute('id')
      if (!id) return
      const coords: { lat: number; lon: number }[] = []
      way.querySelectorAll('nd').forEach((nd) => {
        const ref = nd.getAttribute('ref')
        const pt = ref ? nodes.get(ref) : undefined
        if (pt) coords.push(pt)
      })
      if (coords.length === 0) return
      const lat = coords.reduce((s, p) => s + p.lat, 0) / coords.length
      const lon = coords.reduce((s, p) => s + p.lon, 0) / coords.length
      elements.push({
        type: 'way',
        id,
        lat,
        lon,
        tags: tagsFromOsmXml(way),
        geometry: coords,
      })
    })
    onProgress?.(i + 1, boxes.length)
    if (i < boxes.length - 1) await sleep(700)
  }
  return toStops(track, elements)
}

export async function fetchStopsAlongTrack(
  points: TrackPoint[],
  onProgress?: (done: number, total: number) => void,
): Promise<FoundStops> {
  const track = withAlong(downsample(points, 20))
  try {
    return await fetchViaOverpass(track, onProgress)
  } catch (overpassError) {
    if (trackDistanceKm(points) > 80) {
      throw overpassError instanceof Error
        ? overpassError
        : new Error('OpenStreetMap Overpass is busy. Retry when you have signal.')
    }
    try {
      return await fetchViaOsmMap(track, onProgress)
    } catch (fallbackError) {
      const overpassMessage = errorMessage(overpassError)
      const fallbackMessage = errorMessage(fallbackError)
      throw new Error(
        `Could not fetch stops. Overpass: ${overpassMessage}. OSM fallback: ${fallbackMessage}.`,
      )
    }
  }
}

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(input, { ...init, signal: controller.signal })
  } finally {
    window.clearTimeout(timeout)
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === 'AbortError') return 'request timed out'
  return error instanceof Error ? error.message : 'unknown error'
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
