import type { Stop } from './types'

/**
 * Drop stops that a better one nearby makes pointless.
 *
 * "Nearby" is 1 km along the route plus 3 km for every km of detour saved, so a
 * far-off stop survives only where there is nothing closer. A lower rank is
 * better: it can't be replaced by a higher one, and may itself replace one that
 * is up to 150 m closer to the route. `covers` can veto a replacement.
 */
export function thinStops(
  stops: Stop[],
  rankOf: (stop: Stop) => number,
  covers: (better: Stop, stop: Stop) => boolean = () => true,
): Stop[] {
  const ordered = [...stops].sort(
    (a, b) =>
      rankOf(a) - rankOf(b) || a.distFromRouteM - b.distFromRouteM || a.alongKm - b.alongKm,
  )
  const kept: Stop[] = []
  for (const stop of ordered) {
    const beaten = kept.some((better) => {
      const savedKm = (stop.distFromRouteM - better.distFromRouteM) / 1000
      const slackKm = rankOf(better) < rankOf(stop) ? 0.15 : 0
      if (savedKm < -slackKm) return false
      if (Math.abs(better.alongKm - stop.alongKm) > 1 + 3 * Math.max(0, savedKm)) return false
      return covers(better, stop)
    })
    if (!beaten) kept.push(stop)
  }
  return kept
}
