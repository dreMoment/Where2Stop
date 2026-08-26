import {
  chunkBboxes,
  downsample,
  nearestOnTrack,
  withAlong,
  type BBox,
} from './geo'
import type { Stop, StopType, TrackPoint } from './types'

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
]

type OsmEl = {
  type: string
  id: number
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

async function postOverpass(query: string): Promise<OsmEl[]> {
  let lastError: Error | null = null
  for (const url of ENDPOINTS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: `data=${encodeURIComponent(query)}`,
      })
      if (res.status === 429 || res.status === 504) {
        lastError = new Error(`Overpass busy (${res.status})`)
        continue
      }
      if (!res.ok) {
        lastError = new Error(`Overpass HTTP ${res.status}`)
        continue
      }
      const json = (await res.json()) as { elements?: OsmEl[] }
      return json.elements ?? []
    } catch (err) {
      lastError = err instanceof Error ? err : new Error('Network error')
    }
  }
  throw lastError ?? new Error('Overpass request failed')
}

export async function fetchStopsAlongTrack(
  points: TrackPoint[],
  onProgress?: (done: number, total: number) => void,
): Promise<Stop[]> {
  const track = withAlong(downsample(points, 20))
  const boxes = chunkBboxes(track, 22, 800)
  const byId = new Map<string, OsmEl>()

  for (let i = 0; i < boxes.length; i++) {
    onProgress?.(i, boxes.length)
    const elements = await postOverpass(queryForBox(boxes[i]!))
    for (const el of elements) {
      byId.set(`${el.type}/${el.id}`, el)
    }
    if (i < boxes.length - 1) await sleep(400)
  }
  onProgress?.(boxes.length, boxes.length)

  const waterMaxM = 450
  const groceryMaxM = 900
  const stops: Stop[] = []

  for (const [osmId, el] of byId) {
    const lat = el.lat ?? el.center?.lat
    const lon = el.lon ?? el.center?.lon
    if (lat == null || lon == null) continue
    const type = classify(el.tags)
    if (!type) continue
    const snap = nearestOnTrack(track, lat, lon)
    const maxM = type === 'water' ? waterMaxM : groceryMaxM
    if (snap.distM > maxM) continue
    stops.push({
      osmId,
      type,
      name: stopName(el.tags, type),
      lat,
      lon,
      alongKm: snap.alongKm,
      distFromRouteM: Math.round(snap.distM),
    })
  }

  stops.sort((a, b) => a.alongKm - b.alongKm)
  return stops
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
