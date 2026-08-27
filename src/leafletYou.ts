import * as L from 'leaflet'

export function youPulseIcon(): L.DivIcon {
  return L.divIcon({
    className: 'you-pulse',
    html: '<span class="you-pulse-ring"></span><span class="you-pulse-dot"></span>',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  })
}

export function youPulseMarker(lat: number, lon: number): L.Marker {
  return L.marker([lat, lon], {
    icon: youPulseIcon(),
    zIndexOffset: 1000,
    keyboard: false,
  }).bindPopup('You')
}
