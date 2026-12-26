import * as L from 'leaflet'
import { isDoubtful } from './food'
import { escapeHtml } from './map'
import { stopGlyph } from './stopText'
import type { Stop } from './types'

export type PinState = {
  closed?: boolean
  unknownHours?: boolean
  passed?: boolean
  big?: boolean
  /** Small yellow distance chip beside the pin, e.g. "2.9 km". */
  chip?: string
}

/**
 * Stop pin: water is a round "W" pin, shops a square "G" ("P" for petrol
 * stations, "M" for malls). White means a backup, or water not confirmed as
 * drinkable. A closed shop is a grey
 * square with a bold ✕, unknown hours a dashed outline. The 44px box
 * around the 26px pin is the tap target.
 */
export function stopIcon(stop: Stop, state: PinState = {}): L.DivIcon {
  const kind = state.closed ? 'closed' : stop.type
  const glyph = state.closed ? '✕' : stopGlyph(stop)
  const classes = [
    'stop-pin',
    `stop-pin--${stop.type}`,
    `stop-pin--${kind}`,
    isDoubtful(stop) && !state.closed ? 'stop-pin--doubtful' : '',
    state.big ? 'stop-pin--lg' : '',
    state.passed ? 'stop-pin--passed' : '',
    state.unknownHours && !state.closed ? 'stop-pin--unknown' : '',
  ]
    .filter(Boolean)
    .join(' ')
  const chip = state.chip
    ? `<span class="stop-chip stop-chip--${stop.type}">${escapeHtml(state.chip)}</span>`
    : ''
  return L.divIcon({
    className: 'stop-pin-hit',
    html: `<span class="${classes}" aria-hidden="true">${glyph}</span>${chip}`,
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
