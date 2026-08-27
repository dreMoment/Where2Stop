import {
  bearingDeg,
  formatCompass,
  formatKm,
  haversineM,
  sideOfTrack,
  type LocatedPoint,
} from './geo'
import type { Stop, StopType, TrackPoint } from './types'

export const DETOUR_MAX_M = 3000
export const GROCERY_LOOKBACK_KM = 3
export const GPS_ON_TRACK_M = 3000

export type ReachOpts = {
  track?: LocatedPoint[]
  user?: TrackPoint | null
}

export function withinDetour(stop: Stop): boolean {
  return stop.distFromRouteM <= DETOUR_MAX_M
}

/** Ahead on the route, or a grocery in the last 3 km. */
export function inLookWindow(stop: Stop, fromKm: number): boolean {
  const delta = stop.alongKm - fromKm
  if (delta >= -0.05) return true
  return stop.type === 'grocery' && delta >= -GROCERY_LOOKBACK_KM
}

export function isBehind(stop: Stop, fromKm: number): boolean {
  return stop.alongKm + 0.05 < fromKm
}

/** Ride along the track to the snap, then peel off. */
export function reachKm(stop: Stop, fromKm: number): number {
  return Math.abs(stop.alongKm - fromKm) + stop.distFromRouteM / 1000
}

/** Route offset: left/right of travel, or plain metres off. */
export function formatRouteError(stop: Stop, track?: LocatedPoint[]): string {
  if (track && track.length > 0) {
    const side = sideOfTrack(track, stop.lat, stop.lon)
    const dist = Math.round(side.distM)
    if (side.side === 'on' || dist < 40) {
      return dist < 15 ? 'on route' : `${dist} m off route`
    }
    return `${dist} m ${side.side.toUpperCase()} of route`
  }
  if (stop.distFromRouteM < 15) return 'on route'
  return `${stop.distFromRouteM} m off route`
}

/** Crow-fly from GPS to the stop. */
export function formatFromYou(stop: Stop, user: TrackPoint): string {
  const d = haversineM(user, stop)
  const compass = formatCompass(bearingDeg(user, stop))
  return `${formatKm(d / 1000)} ${compass} from you`
}

/**
 * Reach label for ride cards.
 * `error` is where the stop sits vs the route (and vs you when GPS is on).
 */
export function formatReach(
  stop: Stop,
  fromKm: number,
  opts?: ReachOpts,
): { main: string; detail: string; error: string; back: boolean } {
  const back = isBehind(stop, fromKm)
  const along = Math.abs(stop.alongKm - fromKm)
  const total = reachKm(stop, fromKm)
  const main = back ? `${formatKm(total)} BACK` : formatKm(total)
  const detail = back ? `${formatKm(along)} back along route` : `${formatKm(along)} ahead along route`
  const bits = [formatRouteError(stop, opts?.track)]
  if (opts?.user) bits.push(formatFromYou(stop, opts.user))
  return { main, detail, error: bits.join(' · '), back }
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
  return visibleStops(stops, type, fromKm).find((s) => !isBehind(s, fromKm))
}

export function groceriesInWindow(stops: Stop[], fromKm: number): Stop[] {
  return visibleStops(stops, 'grocery', fromKm)
}
