import { openDB, type IDBPDatabase } from 'idb'
import type { StravaRouteSummary } from './strava'
import type { Race, Stage } from './types'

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

const STAGE_NUMBERS = [1, 2, 3, 4, 5] as const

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

function migrateRace(race: Race): Race {
  const byNumber = new Map(race.stages.map((stage) => [stage.number, stage]))
  return { stages: STAGE_NUMBERS.map((number) => byNumber.get(number) ?? makeStage(number)) }
}

function raceNeedsMigration(race: Race): boolean {
  const numbers = new Set(race.stages.map((stage) => stage.number))
  return STAGE_NUMBERS.some((number) => !numbers.has(number))
}

export async function loadRace(): Promise<Race> {
  const stored = await (await db()).get(STORE, RACE_KEY)
  if (!stored || typeof stored !== 'object') return emptyRace()
  const race = stored as Race
  if (!Array.isArray(race.stages) || race.stages.length === 0) return emptyRace()
  if (!raceNeedsMigration(race)) return race
  const migrated = migrateRace(race)
  await saveRace(migrated)
  return migrated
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

/** Strava route IDs already saved as local GPX anywhere in the race. */
export function collectedStravaRouteIds(race: Race): Set<string> {
  const ids = new Set<string>()
  for (const stage of race.stages) {
    for (const v of stage.variants) {
      if (v.stravaRouteId) ids.add(v.stravaRouteId)
    }
    for (const seg of stage.segments) {
      if (seg.stravaRouteId) ids.add(seg.stravaRouteId)
    }
  }
  return ids
}

export function uid(): string {
  return crypto.randomUUID()
}
