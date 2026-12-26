import {
  MAX_OPENINGS,
  MAX_STOPS_PER_TYPE,
  MAX_TRACK_POINTS,
  PAIR_CODE_HEADER,
  packOpening,
  type GarminRoute,
  type GarminStatus,
  type GarminStop,
} from '../shared/garmin'
import type { SentRoute } from './db'
import { isBackup } from './food'
import { sideOfTrack, withAlong, type LocatedPoint } from './geo'
import { weekHours } from './hours'
import { DETOUR_MAX_M } from './reach'
import type { Race, Stop, StopType, TrackPoint, Variant } from './types'

/** Routes ready to send: the ones you plan to ride first, since the field prefers earlier ones. */
export function garminVariants(race: Race): Variant[] {
  const ready = race.stages.flatMap((stage) =>
    stage.variants
      .filter((variant) => variant.fetchedAt != null)
      .map((variant) => ({ variant, active: variant.id === stage.activeVariantId })),
  )
  return [...ready.filter((r) => r.active), ...ready.filter((r) => !r.active)].map((r) => r.variant)
}

export function toSentRoute(variant: Variant): SentRoute {
  return {
    id: variant.id,
    name: variant.name,
    km: variant.distanceKm,
    fetchedAt: variant.fetchedAt,
  }
}

export type RouteChange = 'new' | 'changed' | 'removed'
export type GarminDiff = { routes: Array<SentRoute & { change?: RouteChange }>; changed: boolean }

/** How the routes on this phone differ from the ones sent last. */
export function diffSent(variants: Variant[], sent: SentRoute[]): GarminDiff {
  const before = new Map(sent.map((route) => [route.id, route]))
  const now = variants.map(toSentRoute)
  const routes: GarminDiff['routes'] = now.map((route) => {
    const old = before.get(route.id)
    if (!old) return { ...route, change: 'new' }
    const same = old.name === route.name && old.fetchedAt === route.fetchedAt
    return same ? route : { ...route, change: 'changed' }
  })
  const ids = new Set(now.map((route) => route.id))
  for (const route of sent) if (!ids.has(route.id)) routes.push({ ...route, change: 'removed' })
  // The order matters too: without a course, the Edge prefers earlier routes.
  const reordered = now.some((route, i) => route.id !== sent[i]?.id)
  return { routes, changed: reordered || routes.some((route) => route.change) }
}

export function buildGarminRoute(variant: Variant): GarminRoute {
  const { points } = variant
  const track = withAlong(points)
  const reachable = [...variant.stops, ...variant.spareWater].filter(
    (s) => s.distFromRouteM <= DETOUR_MAX_M,
  )
  const kept = [
    ...capStops(reachable, 'water'),
    ...capStops(withoutNeedlessBackups(reachable), 'grocery'),
  ].sort((a, b) => a.alongKm - b.alongKm)
  return {
    id: variant.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12),
    n: shorten(variant.name, 40),
    t: simplifyTrack(track).flatMap((p) => [
      Math.round(p.lat * 1e5),
      Math.round(p.lon * 1e5),
      Math.round(p.alongKm * 1000),
    ]),
    s: kept.map((stop) => {
      const { side } = sideOfTrack(track, stop.lat, stop.lon)
      const row: GarminStop = [
        Math.round(stop.alongKm * 1000),
        Math.round(stop.distFromRouteM),
        stop.type === 'water' ? 0 : 1,
        side === 'left' ? -1 : side === 'right' ? 1 : 0,
        shorten(stop.name, 28) + (stop.unconfirmed ? '?' : ''),
      ]
      const week = stop.type === 'grocery' ? weekHours(stop.openingHours) : null
      if (week && week.length <= MAX_OPENINGS) {
        row.push(week.map((o) => packOpening(o.days, o.start, o.length)))
      }
      return row
    }),
  }
}

/** As in ride mode, a backup only counts once no proper food stop is left ahead. */
function withoutNeedlessBackups(stops: Stop[]): Stop[] {
  const lastProper = Math.max(
    -Infinity,
    ...stops.filter((s) => s.type === 'grocery' && !isBackup(s)).map((s) => s.alongKm),
  )
  return stops.filter((s) => !isBackup(s) || s.alongKm > lastProper)
}

async function callGarmin(code: string, init: RequestInit, query = ''): Promise<Response> {
  const res = await fetch(`/api/garmin${query}`, {
    ...init,
    cache: 'no-store',
    headers: { ...init.headers, [PAIR_CODE_HEADER]: code },
  })
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null
    throw new Error(data?.error || `The server answered with an error (${res.status}).`)
  }
  return res
}

/** Replaces everything sent before with these routes. */
export async function sendToGarmin(code: string, variants: Variant[]): Promise<GarminStatus> {
  const res = await callGarmin(code, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ routes: variants.map(buildGarminRoute) }),
  })
  return (await res.json()) as GarminStatus
}

export async function garminStatus(code: string): Promise<GarminStatus> {
  return (await (await callGarmin(code, {}, '?status=1')).json()) as GarminStatus
}

export async function removeFromGarminServer(code: string): Promise<void> {
  await callGarmin(code, { method: 'DELETE' })
}

/** Keep the shortest detour per stretch of road, widening the stretches until the list fits. */
function capStops(stops: Stop[], type: StopType): Stop[] {
  const list = stops.filter((s) => s.type === type)
  let stretchKm = 0.25
  let kept = list
  while (kept.length > MAX_STOPS_PER_TYPE) {
    const best = new Map<number, Stop>()
    for (const stop of list) {
      const key = Math.floor(stop.alongKm / stretchKm)
      const current = best.get(key)
      if (!current || stop.distFromRouteM < current.distFromRouteM) best.set(key, stop)
    }
    kept = [...best.values()]
    stretchKm *= 1.5
  }
  return kept
}

/** Douglas–Peucker, loosening the tolerance until the track fits. */
function simplifyTrack(track: LocatedPoint[]): LocatedPoint[] {
  let toleranceM = 5
  let out = douglasPeucker(track, toleranceM)
  while (out.length > MAX_TRACK_POINTS) {
    toleranceM *= 1.4
    out = douglasPeucker(track, toleranceM)
  }
  return out
}

function douglasPeucker(track: LocatedPoint[], toleranceM: number): LocatedPoint[] {
  if (track.length <= 2) return track
  const keep = new Uint8Array(track.length)
  keep[0] = 1
  keep[track.length - 1] = 1
  const stack: [number, number][] = [[0, track.length - 1]]
  while (stack.length > 0) {
    const [from, to] = stack.pop()!
    let worst = toleranceM
    let split = -1
    for (let i = from + 1; i < to; i++) {
      const d = distToSegmentM(track[i]!, track[from]!, track[to]!)
      if (d > worst) {
        worst = d
        split = i
      }
    }
    if (split < 0) continue
    keep[split] = 1
    stack.push([from, split], [split, to])
  }
  return track.filter((_, i) => keep[i])
}

function distToSegmentM(p: TrackPoint, a: TrackPoint, b: TrackPoint): number {
  const mLat = 111_195
  const mLon = mLat * Math.cos((p.lat * Math.PI) / 180)
  const ax = (a.lon - p.lon) * mLon
  const ay = (a.lat - p.lat) * mLat
  const ex = (b.lon - a.lon) * mLon
  const ey = (b.lat - a.lat) * mLat
  const len2 = ex * ex + ey * ey
  const f = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * ex + ay * ey) / len2))
  return Math.hypot(ax + f * ex, ay + f * ey)
}

function shorten(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`
}
