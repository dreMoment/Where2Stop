import { haversineM } from './geo'
import type { TrackPoint } from './types'

export type RouteResult = {
  points: TrackPoint[]
  distanceM: number
  durationS: number | null
  source: 'osrm' | 'direct'
}

export async function fetchRoute(
  from: TrackPoint,
  to: TrackPoint,
): Promise<RouteResult> {
  const direct = directRoute(from, to)
  if (!navigator.onLine) return direct

  try {
    const url =
      `https://router.project-osrm.org/route/v1/cycling/` +
      `${from.lon},${from.lat};${to.lon},${to.lat}?overview=full&geometries=geojson`
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) })
    if (!res.ok) return direct
    const data = (await res.json()) as {
      routes?: Array<{
        distance: number
        duration: number
        geometry: { coordinates: [number, number][] }
      }>
    }
    const route = data.routes?.[0]
    if (!route?.geometry?.coordinates?.length) return direct
    return {
      points: route.geometry.coordinates.map(([lon, lat]) => ({ lat, lon })),
      distanceM: route.distance,
      durationS: route.duration,
      source: 'osrm',
    }
  } catch {
    return direct
  }
}

function directRoute(from: TrackPoint, to: TrackPoint): RouteResult {
  return {
    points: [from, to],
    distanceM: haversineM(from, to),
    durationS: null,
    source: 'direct',
  }
}

export function formatDuration(s: number): string {
  if (s < 60) return `${Math.round(s)} sec`
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const rem = m % 60
  return rem > 0 ? `${h} h ${rem} min` : `${h} h`
}
