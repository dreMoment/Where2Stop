import * as L from 'leaflet'
import { sampleRouteArrows } from './geo'
import type { TrackPoint } from './types'

function routeArrowIcon(bearing: number): L.DivIcon {
  const deg = Math.round(bearing)
  return L.divIcon({
    className: 'route-dir-arrow',
    html: `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" style="transform:rotate(${deg}deg)">
  <path d="M8 1.5 L14.5 13.5 L8 10.5 L1.5 13.5 Z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/>
</svg>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  })
}

/** Small arrows along a GPX track showing travel direction (north-up maps). */
export function addRouteDirectionArrows(group: L.LayerGroup, points: TrackPoint[]): void {
  for (const sample of sampleRouteArrows(points)) {
    L.marker([sample.lat, sample.lon], {
      icon: routeArrowIcon(sample.bearing),
      interactive: false,
      keyboard: false,
      zIndexOffset: -100,
    }).addTo(group)
  }
}
