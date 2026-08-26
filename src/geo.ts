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
  let bestI = 0
  let bestD = Infinity
  const q = { lat, lon }
  for (let i = 0; i < track.length; i++) {
    const d = haversineM(q, track[i]!)
    if (d < bestD) {
      bestD = d
      bestI = i
    }
  }
  return { index: bestI, distM: bestD, alongKm: track[bestI]?.alongKm ?? 0 }
}

export function coversSegment(
  track: TrackPoint[],
  segment: TrackPoint[],
  maxM = 250,
  minFrac = 0.8,
): boolean {
  if (segment.length === 0) return true
  if (track.length === 0) return false
  const located = withAlong(track)
  const sampled = downsample(segment, 80)
  let ok = 0
  for (const p of sampled) {
    if (nearestOnTrack(located, p.lat, p.lon).distM <= maxM) ok += 1
  }
  return ok / sampled.length >= minFrac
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
