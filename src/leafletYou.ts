import * as L from 'leaflet'

const PULSE_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
  <circle cx="32" cy="32" r="8" fill="#facc15" fill-opacity="0.45">
    <animate attributeName="r" values="8;28" dur="1.5s" repeatCount="indefinite" />
    <animate attributeName="fill-opacity" values="0.45;0" dur="1.5s" repeatCount="indefinite" />
  </circle>
  <circle cx="32" cy="32" r="8" fill="#facc15" fill-opacity="0.45">
    <animate attributeName="r" values="8;28" dur="1.5s" begin="0.75s" repeatCount="indefinite" />
    <animate attributeName="fill-opacity" values="0.45;0" dur="1.5s" begin="0.75s" repeatCount="indefinite" />
  </circle>
  <circle cx="32" cy="32" r="9" fill="#facc15" stroke="#111" stroke-width="3" />
</svg>
`

export function youPulseIcon(): L.DivIcon {
  return L.divIcon({
    className: 'you-pulse',
    html: PULSE_SVG,
    iconSize: [64, 64],
    iconAnchor: [32, 32],
  })
}

export function youPulseMarker(lat: number, lon: number, pane?: string): L.Marker {
  return L.marker([lat, lon], {
    icon: youPulseIcon(),
    ...(pane ? { pane } : {}),
    zIndexOffset: 1000,
    keyboard: false,
  }).bindPopup('You')
}
