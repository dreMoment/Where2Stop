/**
 * [metres along route, detour metres, type (0 water, 1 food), side (-1 left, 0 on route, 1 right), name, hours]
 * Hours are missing when unknown, see `packOpening`.
 */
export type GarminStop = [number, number, 0 | 1, -1 | 0 | 1, string, number[]?]
/** Shops with more different openings a week are sent without hours. */
export const MAX_OPENINGS = 6

/** One number per opening, to save memory on the Edge: 7 bits for the days (Sunday lowest), 11 for the start, 12 for the length. */
export function packOpening(days: number, start: number, length: number): number {
  return (days << 23) | (start << 12) | length
}

/** A route small enough for a Garmin data field. `t` is flat: lat ×1e5, lon ×1e5, metres along route. */
export type GarminRoute = {
  id: string
  n: string
  t: number[]
  s: GarminStop[]
}

export type GarminStatus = {
  /** When the Edge finished loading the routes now on the server, or null if it hasn't. */
  loadedAt: number | null
}

export const MAX_GARMIN_ROUTES = 40
export const MAX_TRACK_POINTS = 700
export const MAX_STOPS_PER_TYPE = 120
export const PAIR_CODE_HEADER = 'x-pair-code'
/**
 * Routes are deleted from the server this long after they were last sent.
 * Vercel charges an extra write for each 60 days.
 */
export const GARMIN_KEEP_DAYS = 60

/** The Edge shows 10 letters and digits without I, L, O and U. Null when it can't be a code. */
export function parsePairCode(input: string): string | null {
  const code = input
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
  return /^[0-9A-HJKMNP-TV-Z]{10}$/.test(code) ? code : null
}
