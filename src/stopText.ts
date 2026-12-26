import { directionToStopDeg, formatKm, type LocatedPoint } from './geo'
import type { FoodKind, Stop } from './types'

/** Short distance label: metres below 1 km. */
export function formatShort(km: number): string {
  if (km < 1) return `${Math.max(10, Math.round((km * 1000) / 10) * 10)} m`
  return formatKm(km)
}

/** Which way a bearing (relative to travel along the route) points. */
export function sideLabel(deg: number | null): 'AHEAD' | 'BEHIND' | 'LEFT' | 'RIGHT' | null {
  if (deg == null) return null
  if (deg <= 30 || deg >= 330) return 'AHEAD'
  if (deg >= 150 && deg <= 210) return 'BEHIND'
  return deg < 180 ? 'RIGHT' : 'LEFT'
}

/** "+40 m detour, left side" — side from the route heading at the stop itself. */
export function detourText(stop: Stop, track?: LocatedPoint[]): string {
  const side = sideLabel(directionToStopDeg(stop, { track }))
  const sideText = side === 'LEFT' || side === 'RIGHT' ? `, ${side.toLowerCase()} side` : ''
  return `+${formatShort(stop.distFromRouteM / 1000)} detour${sideText}`
}

/** "km 3.4 · +40 m detour, left side" */
export function stopFacts(stop: Stop, track?: LocatedPoint[]): string {
  return `km ${stop.alongKm.toFixed(1)} · ${detourText(stop, track)}`
}

/** Distance for aligned columns and hero numbers: metres below 1 km, else always one decimal. */
export function formatDist(km: number): string {
  if (km < 0.05) return '0 m'
  if (km < 1) return formatShort(km)
  return `${km.toFixed(1)} km`
}

const FOOD_TEXT: Record<FoodKind, string> = {
  petrol: 'Petrol station shop',
  small: 'Small shop',
  big: 'Big supermarket',
  bakery: 'Bakery',
  mall: 'Inside a mall, slow stop',
  'petrol-unconfirmed': 'Petrol, shop not confirmed',
}

/** What kind of food stop this is, or a caution for water that may not be drinkable. */
export function kindText(stop: Stop): string | null {
  if (stop.type === 'water') return stop.unconfirmed ? 'Not confirmed as drinkable' : null
  return FOOD_TEXT[stop.food ?? 'small']
}

/** One-letter pin label: W water, P petrol station, M mall, G any other shop. */
export function stopGlyph(stop: Stop): string {
  if (stop.type === 'water') return 'W'
  if (stop.food === 'petrol' || stop.food === 'petrol-unconfirmed') return 'P'
  return stop.food === 'mall' ? 'M' : 'G'
}
