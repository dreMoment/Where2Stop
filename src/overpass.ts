import {
  chunkBboxes,
  downsample,
  nearestOnTrack,
  trackDistanceKm,
  withAlong,
  type BBox,
} from './geo'
import type { Stop, StopType, TrackPoint } from './types'

const OVERPASS_ENDPOINTS = [
  'https://overpass.osm.ch/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
]

const WATER_MAX_M = 3000
const GROCERY_MAX_M = 3000
const OVERPASS_TIMEOUT_MS = 65_000
const OSM_MAP_TIMEOUT_MS = 30_000

type OsmEl = {
  type: string
  id: number | string
  lat?: number
  lon?: number
  center?: { lat: number; lon: number }
  tags?: Record<string, string>
}

function queryForBox(box: BBox): string {
  const bb = `${box.s},${box.w},${box.n},${box.e}`
  return `[out:json][timeout:60];
(
  nwr["amenity"="drinking_water"](${bb});
  nwr["amenity"="water_point"](${bb});
  nwr["man_made"="water_tap"](${bb});
  node["amenity"="fountain"]["drinking_water"!="no"](${bb});
  nwr["shop"~"^(supermarket|convenience|greengrocer|grocery|general|bakery|butcher)$"](${bb});
);
out center tags;`
}

function classify(tags: Record<string, string> | undefined): StopType | null {
  if (!tags) return null
  const shop = tags.shop ?? ''
  if (
    shop === 'supermarket' ||
    shop === 'convenience' ||
    shop === 'greengrocer' ||
    shop === 'grocery' ||
    shop === 'general' ||
    shop === 'bakery' ||
    shop === 'butcher'
  ) {
    return 'grocery'
  }
  if (
    tags.amenity === 'drinking_water' ||
    tags.amenity === 'water_point' ||
    tags['man_made'] === 'water_tap'
  ) {
    return 'water'
  }
  if (tags.amenity === 'fountain' && tags.drinking_water !== 'no') return 'water'
  return null
}

function stopName(tags: Record<string, string> | undefined, type: StopType): string {
  const named = tags?.name || tags?.brand || tags?.operator
  if (named) return named
  if (type === 'water') {
    if (tags?.amenity === 'fountain') return 'Fountain'
    if (tags?.amenity === 'water_point') return 'Water point'
    if (tags?.['man_made'] === 'water_tap') return 'Water tap'
    return 'Drinking water'
  }
  const shop = tags?.shop
  if (shop === 'supermarket') return 'Supermarket'
  if (shop === 'convenience') return 'Convenience store'
  if (shop === 'bakery') return 'Bakery'
  if (shop === 'greengrocer') return 'Greengrocer'
  if (shop === 'butcher') return 'Butcher'
  return 'Grocery'
}

function toStops(track: ReturnType<typeof withAlong>, elements: OsmEl[]): Stop[] {
  const stops: Stop[] = []
  const seen = new Set<string>()
  for (const el of elements) {
    const osmId = `${el.type}/${el.id}`
    if (seen.has(osmId)) continue
    seen.add(osmId)
    const lat = el.lat ?? el.center?.lat
    const lon = el.lon ?? el.center?.lon
    if (lat == null || lon == null) continue
    const type = classify(el.tags)
    if (!type) continue
    const snap = nearestOnTrack(track, lat, lon)
    const maxM = type === 'water' ? WATER_MAX_M : GROCERY_MAX_M
    if (snap.distM > maxM) continue
    stops.push({
      osmId,
      type,
      name: stopName(el.tags, type),
      lat,
      lon,
      alongKm: snap.alongKm,
      distFromRouteM: Math.round(snap.distM),
      openingHours: type === 'grocery' ? el.tags?.opening_hours?.trim() || null : null,
    })
  }
  stops.sort((a, b) => a.alongKm - b.alongKm)
  return stops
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
): Promise<Stop[]> {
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
): Promise<Stop[]> {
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
): Promise<Stop[]> {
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
