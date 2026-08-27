import {
  directionToStopDeg,
  formatKm,
  type LocatedPoint,
} from './geo'
import type { Stop, StopType, TrackPoint } from './types'

export const DETOUR_MAX_M = 3000
/** Water and grocery stops already passed still count within this distance. */
export const LOOKBACK_KM = 3
/** Beyond this, stop distances snap to the nearest track point with a warning. */
export const GPS_ON_TRACK_M = 3000
/** Beyond this while GPS is on, ride mode treats you as off the route and alerts. */
export const OFF_ROUTE_M = 250

export type ReachOpts = {
  track?: LocatedPoint[]
  user?: TrackPoint | null
}

export function withinDetour(stop: Stop): boolean {
  return stop.distFromRouteM <= DETOUR_MAX_M
}

/** Ahead on the route, or a water/grocery stop in the last 3 km. */
export function inLookWindow(stop: Stop, fromKm: number): boolean {
  const delta = stop.alongKm - fromKm
  if (delta >= -0.05) return true
  return delta >= -LOOKBACK_KM
}

export function isBehind(stop: Stop, fromKm: number): boolean {
  return stop.alongKm + 0.05 < fromKm
}

/** Ride along the track to the snap, then peel off. */
export function reachKm(stop: Stop, fromKm: number): number {
  return Math.abs(stop.alongKm - fromKm) + stop.distFromRouteM / 1000
}

/**
 * Reach label for ride cards.
 * `arrowDeg` is the direction to the stop relative to route travel (0 = ahead).
 */
export function formatReach(
  stop: Stop,
  fromKm: number,
  opts?: ReachOpts,
): { main: string; detail: string; arrowDeg: number | null; back: boolean } {
  const back = isBehind(stop, fromKm)
  const along = Math.abs(stop.alongKm - fromKm)
  const total = reachKm(stop, fromKm)
  const main = back ? `${formatKm(total)} BACK` : formatKm(total)
  const detail = back ? `${formatKm(along)} back along route` : `${formatKm(along)} ahead along route`
  const arrowDeg = directionToStopDeg(stop, {
    track: opts?.track,
    user: opts?.user,
    fromKm,
  })
  return { main, detail, arrowDeg, back }
}

export function visibleStops(
  stops: Stop[],
  filter: 'all' | StopType,
  fromKm: number | undefined,
): Stop[] {
  const list = stops.filter((s) => {
    if (!withinDetour(s)) return false
    if (filter !== 'all' && s.type !== filter) return false
    if (fromKm == null) return true
    return inLookWindow(s, fromKm)
  })
  if (fromKm == null) return list
  return [...list].sort((a, b) => {
    const aBack = isBehind(a, fromKm)
    const bBack = isBehind(b, fromKm)
    if (aBack !== bBack) return aBack ? -1 : 1
    if (aBack && bBack) return b.alongKm - a.alongKm
    return a.alongKm - b.alongKm
  })
}

export function nextAhead(stops: Stop[], type: StopType, fromKm: number): Stop | undefined {
  return nextAheadN(stops, type, fromKm, 1)[0]
}

/** Next stops ahead on the route, nearest first, up to `limit`. */
export function nextAheadN(
  stops: Stop[],
  type: StopType,
  fromKm: number,
  limit: number,
): Stop[] {
  return visibleStops(stops, type, fromKm)
    .filter((s) => !isBehind(s, fromKm))
    .slice(0, Math.max(0, limit))
}

export function groceriesInWindow(stops: Stop[], fromKm: number): Stop[] {
  return visibleStops(stops, 'grocery', fromKm)
}
