import * as L from 'leaflet'

/** Carto Voyager. Key from `VITE_CARTO_API_KEY` (.env.local / Vercel). */
const cartoKey = import.meta.env.VITE_CARTO_API_KEY
const BASE_TILE_URL = cartoKey
  ? `https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=${encodeURIComponent(cartoKey)}`
  : 'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png'

export function osmTileLayer(options?: L.TileLayerOptions): L.TileLayer {
  return L.tileLayer(BASE_TILE_URL, {
    maxZoom: 20,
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
