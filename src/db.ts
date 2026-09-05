import { openDB, type IDBPDatabase } from 'idb'
import type { StravaRouteSummary } from '../shared/strava'
import { emptyRace, normalizeRace } from './race'
import type { Race } from './types'

const DB_NAME = 'race-stops'
const STORE = 'kv'
const RACE_KEY = 'race'
const STRAVA_ROUTES_CACHE_KEY = 'strava:routes'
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
  const stored = await (await db()).get(STORE, RACE_KEY)
  const race = normalizeRace(stored)
  if (stored !== undefined && JSON.stringify(stored) !== JSON.stringify(race)) {
    await saveRace(race)
  }
  return race
}

export async function saveRace(race: Race): Promise<void> {
  await (await db()).put(STORE, race, RACE_KEY)
}

export async function clearRace(): Promise<Race> {
  const database = await db()
  const keys = await database.getAllKeys(STORE)
  await Promise.all(
    keys
      .filter(
        (key) =>
          typeof key === 'string' &&
          (key === RACE_KEY || key === STRAVA_ROUTES_CACHE_KEY || key.startsWith('gpx:')),
      )
      .map((key) => database.delete(STORE, key)),
  )
  const race = emptyRace()
  await saveRace(race)
  return race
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

export function uid(): string {
  return crypto.randomUUID()
}
