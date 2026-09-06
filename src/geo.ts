import type { TrackPoint } from './types'

export type LocatedPoint = TrackPoint & { alongKm: number }

const EARTH_M = 6_371_000

export function haversineM(a: TrackPoint, b: TrackPoint): number {
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLon = toRad(b.lon - a.lon)
  const sin =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(sin)))
}

export function withAlong(points: TrackPoint[]): LocatedPoint[] {
  let acc = 0
  return points.map((p, i) => {
    if (i > 0) acc += haversineM(points[i - 1]!, p)
    return { ...p, alongKm: acc / 1000 }
  })
}

export function trackDistanceKm(points: TrackPoint[]): number {
  if (points.length < 2) return 0
  const last = withAlong(points).at(-1)
  return last ? round1(last.alongKm) : 0
}

export function downsample(points: TrackPoint[], minM = 25): TrackPoint[] {
  if (points.length === 0) return []
  const out: TrackPoint[] = [points[0]!]
  for (let i = 1; i < points.length; i++) {
    const p = points[i]!
    if (haversineM(out[out.length - 1]!, p) >= minM) out.push(p)
  }
  const last = points[points.length - 1]!
  const outLast = out[out.length - 1]!
  if (outLast.lat !== last.lat || outLast.lon !== last.lon) out.push(last)
  return out
}

export function nearestOnTrack(
  track: LocatedPoint[],
  lat: number,
  lon: number,
): { index: number; distM: number; alongKm: number } {
  if (track.length === 0) return { index: 0, distM: Infinity, alongKm: 0 }
  if (track.length === 1) {
    return { index: 0, distM: haversineM({ lat, lon }, track[0]!), alongKm: track[0]!.alongKm }
  }

  let bestIndex = 0
  let bestDistM = Infinity
  let bestAlongKm = 0

  for (let i = 0; i < track.length - 1; i++) {
    const a = track[i]!
    const b = track[i + 1]!
    const refLat = ((a.lat + b.lat + lat) / 3) * (Math.PI / 180)
    const lonScale = Math.max(0.01, Math.cos(refLat))
    const bx = (b.lon - a.lon) * lonScale
    const by = b.lat - a.lat
    const qx = (lon - a.lon) * lonScale
    const qy = lat - a.lat
    const lengthSq = bx * bx + by * by
    const fraction = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, (qx * bx + qy * by) / lengthSq))
    const projected = {
      lat: a.lat + (b.lat - a.lat) * fraction,
      lon: a.lon + (b.lon - a.lon) * fraction,
    }
    const distM = haversineM({ lat, lon }, projected)
    if (distM < bestDistM) {
      bestDistM = distM
      bestIndex = i
      bestAlongKm = a.alongKm + (haversineM(a, b) * fraction) / 1000
    }
  }

  return { index: bestIndex, distM: bestDistM, alongKm: bestAlongKm }
}

/** Initial bearing from `from` to `to`, degrees clockwise from north. */
export function bearingDeg(from: TrackPoint, to: TrackPoint): number {
  const toRad = (d: number) => (d * Math.PI) / 180
  const φ1 = toRad(from.lat)
  const φ2 = toRad(to.lat)
  const Δλ = toRad(to.lon - from.lon)
  const y = Math.sin(Δλ) * Math.cos(φ2)
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ)
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
}

export function formatCompass(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const
  return dirs[Math.round(deg / 45) % 8]!
}

/** Travel heading of the track at `index`, degrees clockwise from north. */
export function trackHeadingDeg(track: LocatedPoint[], index: number): number {
  if (track.length < 2) return 0
  const i = Math.max(0, Math.min(index, track.length - 2))
  const a = track[i]!
  const b = track[i + 1]!
  if (a.lat === b.lat && a.lon === b.lon) return 0
  return bearingDeg(a, b)
}

/**
 * Which side of the track travel direction the point lies on.
 * Cross product of route tangent × vector to point: positive = left.
 */
export function sideOfTrack(
  track: LocatedPoint[],
  lat: number,
  lon: number,
): { side: 'left' | 'right' | 'on'; distM: number; alongKm: number; index: number } {
  const snap = nearestOnTrack(track, lat, lon)
  if (track.length < 2 || snap.distM < 40) {
    return { side: 'on', distM: snap.distM, alongKm: snap.alongKm, index: snap.index }
  }
  const i = snap.index
  const a = i === 0 ? track[0]! : track[i - 1]!
  const b = i >= track.length - 1 ? track[i]! : track[i + 1]!
  const snapPt = track[i]!
  const midLat = (snapPt.lat * Math.PI) / 180
  const mPerDegLon = 111_320 * Math.cos(midLat)
  const toE = (lon - snapPt.lon) * mPerDegLon
  const toN = (lat - snapPt.lat) * 111_320
  const te = (b.lon - a.lon) * mPerDegLon
  const tn = (b.lat - a.lat) * 111_320
  const cross = te * toN - tn * toE
  return {
    side: cross >= 0 ? 'left' : 'right',
    distM: snap.distM,
    alongKm: snap.alongKm,
    index: snap.index,
  }
}

/**
 * Direction to a point relative to route travel (0 = ahead along route, 90 = right).
 * Uses GPS when present, otherwise the along-track position or the point's snap on the route.
 */
export function directionToStopDeg(
  target: TrackPoint,
  opts: {
    track?: LocatedPoint[]
    user?: TrackPoint | null
    fromKm?: number
  },
): number | null {
  const track = opts.track
  if (!track || track.length < 2) {
    if (opts.user) return bearingDeg(opts.user, target)
    return null
  }

  let origin: TrackPoint
  let headingIdx: number

  if (opts.user) {
    const snap = nearestOnTrack(track, opts.user.lat, opts.user.lon)
    origin = opts.user
    headingIdx = snap.index
  } else if (opts.fromKm != null) {
    const located = pointAtAlong(track, opts.fromKm)
    headingIdx = located.index
    origin = located.point
  } else {
    const snap = nearestOnTrack(track, target.lat, target.lon)
    const located = pointAtAlong(track, snap.alongKm)
    origin = located.point
    headingIdx = located.index
  }

  if (haversineM(origin, target) < 8) return null

  const heading = trackHeadingDeg(track, headingIdx)
  const toTarget = bearingDeg(origin, target)
  return ((toTarget - heading) + 360) % 360
}

function pointAtAlong(
  track: LocatedPoint[],
  alongKm: number,
): { point: TrackPoint; index: number } {
  let low = 0
  let high = track.length - 1
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (track[mid]!.alongKm < alongKm) low = mid + 1
    else high = mid
  }
  const index = Math.max(0, Math.min(low - (low > 0 ? 1 : 0), track.length - 2))
  const before = track[index]!
  const after = track[index + 1]!
  const span = after.alongKm - before.alongKm
  const fraction = span <= 0 ? 0 : Math.max(0, Math.min(1, (alongKm - before.alongKm) / span))
  return {
    index,
    point: {
      lat: before.lat + (after.lat - before.lat) * fraction,
      lon: before.lon + (after.lon - before.lon) * fraction,
    },
  }
}

export type BBox = { s: number; w: number; n: number; e: number }

export function chunkBboxes(
  points: TrackPoint[],
  chunkKm = 25,
  padM = 900,
): BBox[] {
  const along = withAlong(points)
  if (along.length === 0) return []
  const chunks: BBox[] = []
  let start = 0
  for (let i = 0; i < along.length; i++) {
    const span = along[i]!.alongKm - along[start]!.alongKm
    const endChunk = span >= chunkKm || i === along.length - 1
    if (!endChunk) continue
    const slice = along.slice(start, i + 1)
    let s = 90
    let n = -90
    let w = 180
    let e = -180
    for (const p of slice) {
      s = Math.min(s, p.lat)
      n = Math.max(n, p.lat)
      w = Math.min(w, p.lon)
      e = Math.max(e, p.lon)
    }
    const midLat = ((s + n) / 2) * (Math.PI / 180)
    const padLat = padM / 111_320
    const padLon = padM / (111_320 * Math.max(0.2, Math.cos(midLat)))
    chunks.push({ s: s - padLat, w: w - padLon, n: n + padLat, e: e + padLon })
    start = i
  }
  return chunks
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10
}

export function formatKm(km: number): string {
  if (km < 0.05) return '0 km'
  if (km < 1) return `${Math.round(km * 1000)} m`
  return `${round1(km)} km`
}

export type RouteArrowSample = {
  lat: number
  lon: number
  bearing: number
}

/** Place ~one arrow every few hundred metres, capped for long races. */
export function sampleRouteArrows(points: TrackPoint[]): RouteArrowSample[] {
  if (points.length < 2) return []

  const totalM = trackDistanceKm(points) * 1000
  if (totalM < 80) return []

  const targetCount = Math.min(36, Math.max(2, Math.round(totalM / 650)))
  const spacingM = totalM / (targetCount + 1)
  const samples: RouteArrowSample[] = []
  let dist = 0
  let nextAt = spacingM

  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!
    const b = points[i]!
    const segM = haversineM(a, b)
    if (segM < 0.5) {
      dist += segM
      continue
    }
    while (nextAt <= dist + segM + 1e-6 && samples.length < targetCount) {
      const t = Math.max(0, Math.min(1, (nextAt - dist) / segM))
      samples.push({
        lat: a.lat + (b.lat - a.lat) * t,
        lon: a.lon + (b.lon - a.lon) * t,
        bearing: bearingDeg(a, b),
      })
      nextAt += spacingM
    }
    dist += segM
  }

  return samples
}
