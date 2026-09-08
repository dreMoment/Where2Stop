import { openDB, type IDBPDatabase } from 'idb'
import type { StravaRouteSummary } from '../shared/strava'
import { normalizeRace } from './race'
import type { Race } from './types'

const DB_NAME = 'where2stop'
const LEGACY_DB_NAME = 'race-stops'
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

async function copyLegacyDatabase(target: IDBPDatabase): Promise<void> {
  if ((await target.count(STORE)) > 0) return

  if (typeof indexedDB.databases === 'function') {
    const listed = await indexedDB.databases()
    if (!listed.some((entry) => entry.name === LEGACY_DB_NAME)) return
  }

  let legacy: IDBPDatabase | undefined
  let createdEmpty = false
  try {
    legacy = await openDB(LEGACY_DB_NAME)
    if (!legacy.objectStoreNames.contains(STORE)) {
      createdEmpty = true
      return
    }
    const keys = await legacy.getAllKeys(STORE)
    if (keys.length === 0) {
      createdEmpty = typeof indexedDB.databases !== 'function'
      return
    }
    const source = legacy
    const values = await Promise.all(keys.map((key) => source.get(STORE, key)))
    const tx = target.transaction(STORE, 'readwrite')
    await Promise.all(keys.map((key, index) => tx.store.put(values[index], key)))
    await tx.done
  } catch {
    // No usable pre-rename database — start fresh under Where2Stop.
  } finally {
    legacy?.close()
    if (createdEmpty) indexedDB.deleteDatabase(LEGACY_DB_NAME)
  }
}

function db() {
  if (!dbPromise) {
    dbPromise = (async () => {
      const database = await openDB(DB_NAME, DB_VERSION, {
        upgrade(next, oldVersion) {
          if (!next.objectStoreNames.contains(STORE)) {
            next.createObjectStore(STORE)
          }
          // v2 keeps using the same kv store for raw GPX blobs keyed by gpx:<id>
          void oldVersion
        },
      })
      await copyLegacyDatabase(database)
      return database
    })()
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

export function uid(): string {
  return crypto.randomUUID()
}
