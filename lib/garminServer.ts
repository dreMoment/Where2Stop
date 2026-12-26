import { createHash } from 'node:crypto'
import {
  MAX_GARMIN_ROUTES,
  MAX_STOPS_PER_TYPE,
  MAX_TRACK_POINTS,
  type GarminRoute,
  type GarminStop,
} from '../shared/garmin.js'
import type { FileStore } from './garminStore.js'

/** The rows of all routes, so nothing has to list the folder: Vercel's free plan allows few listings. */
const INDEX_FILE = 'index'
/** Left by an Edge that uses a code, so the app can spot a mistyped one. */
const PAIRED_FILE = 'paired'

/** Page sizes that keep each download around 4 KB, which suits Bluetooth and the Edge's memory. */
const POINTS_PER_PAGE = 200
const STOPS_PER_PAGE = 40

/** [id, version, name, pages, length in metres, min lat, min lon, max lat, max lon], degrees ×1e5 */
export type GarminRow = [string, string, string, number, number, number, number, number, number]
type Page = { t: number[] } | { s: GarminStop[] }

const ROUTE_ID = /^[a-zA-Z0-9]{1,12}$/

function hash(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

/** The code itself is never stored. */
function folderOf(code: string): string {
  return `garmin/${hash(`where2stop:${code}`).slice(0, 40)}`
}

function isWhole(value: unknown, min: number, max: number): value is number {
  return Number.isInteger(value) && (value as number) >= min && (value as number) <= max
}

function isStop(value: unknown): value is GarminStop {
  return (
    Array.isArray(value) &&
    value.length === 5 &&
    isWhole(value[0], 0, 1e8) &&
    isWhole(value[1], 0, 1e5) &&
    isWhole(value[2], 0, 1) &&
    isWhole(value[3], -1, 1) &&
    typeof value[4] === 'string' &&
    value[4].length <= 40
  )
}

function isRoute(value: unknown): value is GarminRoute {
  if (!value || typeof value !== 'object') return false
  const { id, n, t, s } = value as Partial<Record<keyof GarminRoute, unknown>>
  return (
    typeof id === 'string' &&
    ROUTE_ID.test(id) &&
    typeof n === 'string' &&
    n.length <= 60 &&
    Array.isArray(t) &&
    t.length >= 6 &&
    t.length <= MAX_TRACK_POINTS * 3 &&
    t.length % 3 === 0 &&
    t.every((v, i) =>
      i % 3 === 0 ? isWhole(v, -9e6, 9e6) : i % 3 === 1 ? isWhole(v, -18e6, 18e6) : isWhole(v, 0, 1e8),
    ) &&
    Array.isArray(s) &&
    s.length <= MAX_STOPS_PER_TYPE * 2 &&
    s.every(isStop)
  )
}

/** The routes in an upload, or null when it isn't one the app could have made. */
export function parseUpload(body: unknown): GarminRoute[] | null {
  const routes = body && typeof body === 'object' ? (body as { routes?: unknown }).routes : null
  if (!Array.isArray(routes) || routes.length === 0 || routes.length > MAX_GARMIN_ROUTES) return null
  if (!routes.every(isRoute)) return null
  return new Set(routes.map((r) => r.id)).size === routes.length ? routes : null
}

function chunk<T>(list: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, (i + 1) * size),
  )
}

function pagesOf(route: GarminRoute): Page[] {
  return [
    ...chunk(route.t, POINTS_PER_PAGE * 3).map((t) => ({ t })),
    ...chunk(route.s, STOPS_PER_PAGE).map((s) => ({ s })),
  ]
}

function fileOf([id, version]: GarminRow): string {
  return `${id}.${version}`
}

async function readIndex(store: FileStore, folder: string): Promise<GarminRow[]> {
  const text = await store.read(folder, INDEX_FILE, 'latest')
  return text ? (JSON.parse(text) as GarminRow[]) : []
}

export async function saveRoutes(
  store: FileStore,
  code: string,
  routes: GarminRoute[],
): Promise<{ paired: boolean }> {
  const folder = folderOf(code)
  const [before, paired] = await Promise.all([
    readIndex(store, folder),
    store.read(folder, PAIRED_FILE, 'latest'),
  ])
  const files = routes.map((route) => {
    const pages = pagesOf(route)
    const text = JSON.stringify(pages)
    const lats = route.t.filter((_, i) => i % 3 === 0)
    const lons = route.t.filter((_, i) => i % 3 === 1)
    const row: GarminRow = [
      route.id,
      hash(route.n + text).slice(0, 8),
      route.n,
      pages.length,
      route.t[route.t.length - 1]!,
      Math.min(...lats),
      Math.min(...lons),
      Math.max(...lats),
      Math.max(...lons),
    ]
    return { row, text }
  })
  // The index goes last, so an Edge that syncs meanwhile never finds a route missing.
  await Promise.all(files.map((f) => store.write(folder, fileOf(f.row), f.text)))
  await store.write(folder, INDEX_FILE, JSON.stringify(files.map((f) => f.row)))
  const current = new Set(files.map((f) => fileOf(f.row)))
  await store.remove(
    folder,
    before.map(fileOf).filter((name) => !current.has(name)),
  )
  return { paired: paired !== null }
}

/** The route list for an Edge. Asking for it is what marks the code as paired. */
export async function listRoutes(store: FileStore, code: string): Promise<GarminRow[]> {
  const folder = folderOf(code)
  const [rows, paired] = await Promise.all([
    readIndex(store, folder),
    store.read(folder, PAIRED_FILE, 'latest'),
  ])
  if (paired === null) await store.write(folder, PAIRED_FILE, '{}')
  return rows
}

export async function readPage(
  store: FileStore,
  code: string,
  id: string,
  version: string,
  page: number,
): Promise<Page | null> {
  if (!ROUTE_ID.test(id) || !/^[0-9a-f]{8}$/.test(version)) return null
  // A version never changes, so a cached copy is fine.
  const text = await store.read(folderOf(code), `${id}.${version}`, 'cached')
  return text ? ((JSON.parse(text) as Page[])[page] ?? null) : null
}

export async function removeRoutes(store: FileStore, code: string): Promise<void> {
  const folder = folderOf(code)
  const rows = await readIndex(store, folder)
  await store.remove(folder, [INDEX_FILE, ...rows.map(fileOf)])
}
