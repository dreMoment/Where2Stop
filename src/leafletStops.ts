import * as L from 'leaflet'
import type { Stop } from './types'

/**
 * Stop pin: water is a round "W" pin, grocery a square "G" pin, a closed shop
 * a grey square with a bold ✕. The 44px box around the 26px pin is the tap target.
 */
export function stopIcon(stop: Stop, closed: boolean, big = false, passed = false): L.DivIcon {
  const kind = closed ? 'closed' : stop.type
  const glyph = closed ? '✕' : stop.type === 'water' ? 'W' : 'G'
  return L.divIcon({
    className: 'stop-pin-hit',
    html: `<span class="stop-pin stop-pin--${stop.type} stop-pin--${kind}${big ? ' stop-pin--lg' : ''}${passed ? ' stop-pin--passed' : ''}" aria-hidden="true">${glyph}</span>`,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
  })
}

/** Start/finish flag, drawn beside the track end so it never hides a stop pin. */
export function endIcon(label: 'S' | 'F'): L.DivIcon {
  return L.divIcon({
    className: 'route-end-hit',
    html: `<span class="route-end route-end--${label === 'S' ? 'start' : 'finish'}" aria-hidden="true">${label}</span>`,
    iconSize: [28, 28],
    // Offset up-left of the point so the pin of a stop at the very end stays visible.
    iconAnchor: [34, 34],
  })
}
