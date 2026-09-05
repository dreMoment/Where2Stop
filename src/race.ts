import { trackDistanceKm } from './geo'
import type { MandatorySegment, Race, Stage, Stop, TrackPoint, Variant } from './types'

export const STAGE_NUMBERS = [1, 2, 3, 4, 5] as const

function makeStage(number: number): Stage {
  return {
    id: `stage-${number}`,
    number,
    name: `Stage ${number}`,
    activeVariantId: null,
    variants: [],
    segments: [],
  }
}

export function emptyRace(): Race {
  return { stages: STAGE_NUMBERS.map(makeStage) }
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function text(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback
}

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function source(value: unknown): 'upload' | 'strava' | undefined {
  return value === 'upload' || value === 'strava' ? value : undefined
}

function point(value: unknown): TrackPoint | null {
  const item = record(value)
  if (!item) return null
  const lat = finite(item.lat, NaN)
  const lon = finite(item.lon, NaN)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null
  const ele = finite(item.ele, NaN)
  return Number.isFinite(ele) ? { lat, lon, ele } : { lat, lon }
}

function points(value: unknown): TrackPoint[] {
  return Array.isArray(value)
    ? value.map(point).filter((item): item is TrackPoint => item !== null)
    : []
}

function stop(value: unknown): Stop | null {
  const item = record(value)
  if (!item || (item.type !== 'water' && item.type !== 'grocery')) return null
  const location = point(item)
  if (!location) return null
  const osmId = text(item.osmId, '')
  if (!osmId) return null
  const openingHours =
    typeof item.openingHours === 'string'
      ? item.openingHours.trim() || null
      : item.openingHours === null
        ? null
        : undefined
  return {
    osmId,
    type: item.type,
    name: text(item.name, item.type === 'water' ? 'Drinking water' : 'Grocery'),
    ...location,
    alongKm: Math.max(0, finite(item.alongKm, 0)),
    distFromRouteM: Math.max(0, finite(item.distFromRouteM, 0)),
    ...(openingHours !== undefined ? { openingHours } : {}),
  }
}

function variant(value: unknown): Variant | null {
  const item = record(value)
  if (!item) return null
  const id = text(item.id, '')
  const track = points(item.points)
  if (!id || track.length < 2) return null
  const stops = Array.isArray(item.stops)
    ? item.stops.map(stop).filter((entry): entry is Stop => entry !== null)
    : []
  const origin = source(item.source)
  return {
    id,
    name: text(item.name, 'Unnamed track'),
    filename: text(item.filename, 'unknown.gpx'),
    createdAt: finite(item.createdAt, 0),
    points: track,
    distanceKm: Math.max(0, finite(item.distanceKm, trackDistanceKm(track))),
    stops,
    fetchedAt: item.fetchedAt === null ? null : finite(item.fetchedAt, 0) || null,
    fetchError: typeof item.fetchError === 'string' ? item.fetchError : null,
    ...(origin ? { source: origin } : {}),
    ...(typeof item.stravaRouteId === 'string'
      ? { stravaRouteId: item.stravaRouteId }
      : {}),
  }
}

function segment(value: unknown): MandatorySegment | null {
  const item = record(value)
  if (!item) return null
  const id = text(item.id, '')
  const track = points(item.points)
  if (!id || track.length < 2) return null
  const origin = source(item.source)
  return {
    id,
    name: text(item.name, 'Unnamed segment'),
    filename: text(item.filename, 'unknown.gpx'),
    createdAt: finite(item.createdAt, 0),
    points: track,
    ...(origin ? { source: origin } : {}),
    ...(typeof item.stravaRouteId === 'string'
      ? { stravaRouteId: item.stravaRouteId }
      : {}),
  }
}

function normalizeStage(value: unknown, number: number): Stage {
  const defaults = makeStage(number)
  const item = record(value)
  if (!item) return defaults
  const variants = Array.isArray(item.variants)
    ? item.variants.map(variant).filter((entry): entry is Variant => entry !== null)
    : []
  const segments = Array.isArray(item.segments)
    ? item.segments.map(segment).filter((entry): entry is MandatorySegment => entry !== null)
    : []
  const requestedActive = typeof item.activeVariantId === 'string' ? item.activeVariantId : null
  const activeVariantId = variants.some((entry) => entry.id === requestedActive)
    ? requestedActive
    : variants[0]?.id ?? null
  return {
    id: text(item.id, defaults.id),
    number,
    name: text(item.name, defaults.name),
    activeVariantId,
    variants,
    segments,
  }
}

/** Convert old or partially-corrupt IndexedDB data into the current safe shape. */
export function normalizeRace(value: unknown): Race {
  const race = record(value)
  const rawStages = Array.isArray(race?.stages) ? race.stages : []
  const byNumber = new Map<number, unknown>()
  for (const value of rawStages) {
    const item = record(value)
    const number = finite(item?.number, NaN)
    if (Number.isInteger(number) && !byNumber.has(number)) byNumber.set(number, value)
  }
  return {
    stages: STAGE_NUMBERS.map((number) => normalizeStage(byNumber.get(number), number)),
  }
}

/** Strava route IDs already saved as local GPX anywhere in the race. */
export function collectedStravaRouteIds(race: Race): Set<string> {
  const ids = new Set<string>()
  for (const stage of race.stages) {
    for (const entry of [...stage.variants, ...stage.segments]) {
      if (entry.stravaRouteId) ids.add(entry.stravaRouteId)
    }
  }
  return ids
}
