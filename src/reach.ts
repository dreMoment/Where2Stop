import { formatKm } from './geo'
import type { Stop, StopType } from './types'

export const DETOUR_MAX_M = 3000
export const GROCERY_LOOKBACK_KM = 3
export const GPS_ON_TRACK_M = 3000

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

export function formatReach(stop: Stop, fromKm: number): { main: string; detail: string; back: boolean } {
  const back = isBehind(stop, fromKm)
  const along = Math.abs(stop.alongKm - fromKm)
  const total = reachKm(stop, fromKm)
  const main = back ? `${formatKm(total)} BACK` : formatKm(total)
  const bits = [`${formatKm(along)} along`]
  if (stop.distFromRouteM >= 80) bits.push(`${stop.distFromRouteM} m off route`)
  return { main, detail: bits.join(' · '), back }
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
