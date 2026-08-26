import { openDB, type IDBPDatabase } from 'idb'
import type { Race, Stage } from './types'

const DB_NAME = 'race-stops'
const STORE = 'kv'
const RACE_KEY = 'race'

let dbPromise: Promise<IDBPDatabase> | null = null

function db() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, 1, {
      upgrade(database) {
        if (!database.objectStoreNames.contains(STORE)) {
          database.createObjectStore(STORE)
        }
      },
    })
  }
  return dbPromise
}

export function emptyRace(): Race {
  const stages: Stage[] = [1, 2, 3, 4].map((number) => ({
    id: `stage-${number}`,
    number,
    name: `Stage ${number}`,
    activeVariantId: null,
    variants: [],
    segments: [],
  }))
  return { stages }
}

export async function loadRace(): Promise<Race> {
  const stored = await (await db()).get(STORE, RACE_KEY)
  if (!stored || typeof stored !== 'object') return emptyRace()
  const race = stored as Race
  if (!Array.isArray(race.stages) || race.stages.length === 0) return emptyRace()
  return race
}

export async function saveRace(race: Race): Promise<void> {
  await (await db()).put(STORE, race, RACE_KEY)
}

export async function clearRace(): Promise<Race> {
  const race = emptyRace()
  await saveRace(race)
  return race
}

export function uid(): string {
  return crypto.randomUUID()
}
