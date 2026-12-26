import {
  directionToStopDeg,
  formatKm,
  type LocatedPoint,
} from './geo'
import { isBackup } from './food'
import { openingState, type OpenState } from './hours'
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

/** A cautious guess with short breaks, to estimate when you reach a shop. */
export const RIDE_KMH = 20

export function arrivalAt(stop: Stop, fromKm: number, now: Date): Date {
  return new Date(now.getTime() + (reachKm(stop, fromKm) / RIDE_KMH) * 3_600_000)
}

/** Opening state when you get there, not now. */
export function stateOnArrival(stop: Stop, fromKm: number, now: Date): OpenState {
  return openingState(stop.openingHours, arrivalAt(stop, fromKm, now))
}

export function closedOnArrival(stop: Stop, fromKm: number, now: Date): boolean {
  return stop.type === 'grocery' && stateOnArrival(stop, fromKm, now).status === 'closed'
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
  const main = back ? `${formatKm(total)} behind` : formatKm(total)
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
  // Passed stops first, then stops ahead; each group nearest to reach first
  // (route distance plus detour), so the numbers on screen always count up.
  return [...list].sort((a, b) => {
    const aBack = isBehind(a, fromKm)
    const bBack = isBehind(b, fromKm)
    if (aBack !== bBack) return aBack ? -1 : 1
    return reachKm(a, fromKm) - reachKm(b, fromKm) || a.alongKm - b.alongKm
  })
}

/** Next stops ahead on the route, nearest to reach first, up to `limit`. */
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

/**
 * The food stop to aim for, and a backup worth knowing about. Shops that will be
 * closed when you get there are skipped, unless nothing else is left.
 * Backups (malls, petrol stations without a confirmed shop) only become the
 * main stop when nothing better is left on the route.
 */
export function nextFood(
  stops: Stop[],
  fromKm: number,
  now: Date,
): { main?: Stop; backup?: Stop } {
  const ahead = nextAheadN(stops, 'grocery', fromKm, stops.length)
  const isOpen = (stop: Stop) => !closedOnArrival(stop, fromKm, now)
  const proper = ahead.filter((stop) => !isBackup(stop))
  const spare = ahead.filter(isBackup)
  if (proper.length === 0) return { main: spare.find(isOpen) ?? spare[0] }
  const main = proper.find(isOpen) ?? proper[0]!
  const backup = spare.find(isOpen)
  const useful = backup && (!isOpen(main) || reachKm(backup, fromKm) < reachKm(main, fromKm))
  return { main, ...(useful ? { backup } : {}) }
}

/** A stretch this long without confirmed water is worth a warning. */
export const DRY_KM = 10
/** Warn this far before the last tap, while there is still a choice of taps. */
export const DRY_WARN_AHEAD_KM = 3

export type DryStretch = {
  /** Last confirmed tap before it. Missing when there is none left ahead. */
  last?: Stop
  /** Distance to the next confirmed tap (detour included) or to the finish. */
  km: number
  toFinish: boolean
}

/**
 * The next long stretch without confirmed water, if its last tap is the next
 * one ahead or comes up soon. Give it every known tap, not the short list.
 */
export function dryStretch(water: Stop[], fromKm: number, finishKm: number): DryStretch | null {
  const taps = water
    .filter((stop) => stop.type === 'water' && !stop.unconfirmed && !isBehind(stop, fromKm))
    .sort((a, b) => a.alongKm - b.alongKm)
  if (taps.length === 0) {
    const km = finishKm - fromKm
    return km >= DRY_KM ? { km, toFinish: true } : null
  }
  for (const [index, last] of taps.entries()) {
    if (index > 0 && last.alongKm - fromKm > DRY_WARN_AHEAD_KM) return null
    const later = taps.slice(index + 1)
    const km = later.length
      ? Math.min(...later.map((tap) => reachKm(tap, last.alongKm)))
      : finishKm - last.alongKm
    if (km >= DRY_KM) return { last, km, toFinish: later.length === 0 }
  }
  return null
}

/** Warning for the water card; `next` is the tap that card shows. */
export function dryText(dry: DryStretch, next: Stop, fromKm: number): string {
  const km = `${Math.round(dry.km)} km`
  const span = dry.toFinish ? `until the finish (${km})` : `for ${km}`
  if (!dry.last) return `No confirmed water ${span}`
  if (dry.last.osmId === next.osmId) return `Fill up here: last confirmed water ${span}`
  return `Fill up soon: after ${formatKm(Math.max(0, dry.last.alongKm - fromKm))}, no confirmed water ${span}`
}

/** How many stops of each type the "After that" list shows. */
const COMING_UP_EACH = 2

/**
 * The next few water and food stops after the ones in `skip`, nearest first.
 * Each type has its own places, so one can't crowd out the other. Shops surely
 * closed from when you get there until the end of that day are left out; ones that
 * open later that day stay.
 */
export function comingUp(
  stops: Stop[],
  fromKm: number,
  now: Date,
  skip: ReadonlySet<string | undefined>,
): Stop[] {
  const next = (type: StopType) =>
    nextAheadN(stops, type, fromKm, stops.length)
      .filter(
        (stop) =>
          !skip.has(stop.osmId) &&
          !(type === 'grocery' && stateOnArrival(stop, fromKm, now).closedRestOfToday),
      )
      .slice(0, COMING_UP_EACH)
  return [...next('water'), ...next('grocery')].sort(
    (a, b) => reachKm(a, fromKm) - reachKm(b, fromKm),
  )
}
