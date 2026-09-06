import * as L from 'leaflet'

/** Carto Positron: OSM data with far fewer POI icons and quieter minor paths. */
const BASE_TILE_URL = 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png'

export function osmTileLayer(options?: L.TileLayerOptions): L.TileLayer {
  return L.tileLayer(BASE_TILE_URL, {
    maxZoom: 20,
    subdomains: 'abcd',
    attribution: '&copy; OpenStreetMap &copy; CARTO',
    ...options,
  })
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
