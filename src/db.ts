import { openDB, type IDBPDatabase } from 'idb'
import type { StravaRouteSummary } from '../shared/strava'
import { normalizeRace } from './race'
import type { Race } from './types'

// Internal storage id. Keep this stable — renaming IndexedDB wipes offline
// GPX/stops on installed PWAs.
const DB_NAME = 'race-stops'
const STORE = 'kv'
const RACE_KEY = 'race'
const STRAVA_ROUTES_CACHE_KEY = 'strava:routes'
const GARMIN_KEY = 'garmin-edge'
const DB_VERSION = 2

export type StoredGpx = {
  id: string
  filename: string
  xml: string
  source: 'upload' | 'strava'
  stravaRouteId?: string
  savedAt: number
}

let dbPromise: Promise<IDBPDatabase> | null = null

function db() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(database, oldVersion) {
        if (!database.objectStoreNames.contains(STORE)) {
          database.createObjectStore(STORE)
        }
        // v2 keeps using the same kv store for raw GPX blobs keyed by gpx:<id>
        void oldVersion
      },
    })
  }
  return dbPromise
}

function gpxKey(id: string): string {
  return `gpx:${id}`
}

export async function loadRace(): Promise<Race> {
  const database = await db()
  const stored: unknown = await database.get(STORE, RACE_KEY)
  const race = normalizeRace(stored)
  if (stored !== undefined && JSON.stringify(stored) !== JSON.stringify(race)) {
    await saveRace(race)
  }

  // Mandatory segments were removed from the data model. Clean up their raw
  // GPX blobs during migration, without risking a variant that happens to use
  // the same ID in malformed legacy data.
  if (stored && typeof stored === 'object' && 'stages' in stored && Array.isArray(stored.stages)) {
    const liveIds = new Set(race.stages.flatMap((stage) => stage.variants.map((entry) => entry.id)))
    const legacySegmentIds = stored.stages.flatMap((stage) => {
      if (!stage || typeof stage !== 'object' || !('segments' in stage)) return []
      const segments = stage.segments
      if (!Array.isArray(segments)) return []
      return segments.flatMap((segment) => {
        if (!segment || typeof segment !== 'object' || !('id' in segment)) return []
        return typeof segment.id === 'string' && !liveIds.has(segment.id) ? [segment.id] : []
      })
    })
    await Promise.allSettled(
      legacySegmentIds.map((id) => database.delete(STORE, gpxKey(id))),
    )
  }
  return race
}

export async function saveRace(race: Race): Promise<void> {
  await (await db()).put(STORE, race, RACE_KEY)
}

export async function saveGpxFile(entry: StoredGpx): Promise<void> {
  await (await db()).put(STORE, entry, gpxKey(entry.id))
}

export async function loadGpxFile(id: string): Promise<StoredGpx | null> {
  const stored = await (await db()).get(STORE, gpxKey(id))
  if (!stored || typeof stored !== 'object') return null
  return stored as StoredGpx
}

export async function deleteGpxFile(id: string): Promise<void> {
  await (await db()).delete(STORE, gpxKey(id))
}

export async function loadStravaRoutesCache(): Promise<StravaRouteSummary[] | null> {
  const stored = await (await db()).get(STORE, STRAVA_ROUTES_CACHE_KEY)
  if (!Array.isArray(stored)) return null
  return stored as StravaRouteSummary[]
}

export async function saveStravaRoutesCache(routes: StravaRouteSummary[]): Promise<void> {
  await (await db()).put(STORE, routes, STRAVA_ROUTES_CACHE_KEY)
}

export async function clearStravaRoutesCache(): Promise<void> {
  await (await db()).delete(STORE, STRAVA_ROUTES_CACHE_KEY)
}

export type SentRoute = { id: string; name: string; km: number; fetchedAt: number | null }

export type GarminLink = {
  code: string
  /** What was sent last, and when. Missing until the first send and after removing it. */
  sent?: { at: number; routes: SentRoute[]; loadedAt?: number }
}

export async function loadGarminLink(): Promise<GarminLink | null> {
  return ((await (await db()).get(STORE, GARMIN_KEY)) as GarminLink | undefined) ?? null
}

export async function saveGarminLink(link: GarminLink): Promise<void> {
  await (await db()).put(STORE, link, GARMIN_KEY)
}

export function uid(): string {
  return crypto.randomUUID()
}
