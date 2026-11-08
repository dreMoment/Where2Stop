import { useEffect, useRef } from 'react'
import * as L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { openingState } from '../hours'
import { addRouteDirectionArrows } from '../leafletRoute'
import { youPulseMarker } from '../leafletYou'
import { escapeHtml, osmTileLayer } from '../map'
import type { Stop, TrackPoint } from '../types'

type Props = {
  points: TrackPoint[]
  stops: Stop[]
  user?: { lat: number; lon: number } | null
  /** Frame the map tightly around the rider. Re-applied whenever it turns on. */
  focusUser?: boolean
  className?: string
  now?: Date
  onStopClick?: (stop: Stop) => void
}

/**
 * Stop pin: water is a round pin with a drop, grocery a square pin with a
 * basket letter. Closed shops are grey with a diagonal strike. The 40px box
 * around the visible 26px pin is the tap target.
 */
function stopIcon(stop: Stop, closed: boolean): L.DivIcon {
  const kind = closed ? 'closed' : stop.type
  const glyph = stop.type === 'water' ? 'W' : 'G'
  return L.divIcon({
    className: 'stop-pin-hit',
    html: `<span class="stop-pin stop-pin--${kind} stop-pin--${stop.type}" aria-hidden="true">${glyph}</span>`,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
  })
}

function endIcon(label: 'S' | 'F'): L.DivIcon {
  return L.divIcon({
    className: 'route-end-hit',
    html: `<span class="route-end route-end--${label === 'S' ? 'start' : 'finish'}" aria-hidden="true">${label}</span>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  })
}

export function MapView({ points, stops, user, focusUser = false, className, now, onStopClick }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.LayerGroup | null>(null)
  const userRef = useRef<{ lat: number; lon: number } | null>(null)
  const locateRef = useRef<HTMLAnchorElement | null>(null)
  /** Keep pan/zoom until the map is closed (unmounted). */
  const hasFittedRef = useRef(false)

  useEffect(() => {
    const el = wrapRef.current
    if (!el || mapRef.current) return
    const map = L.map(el, {
      zoomControl: true,
      attributionControl: true,
    })
    osmTileLayer().addTo(map)
    // Stops above the direction arrows (markerPane is z 600), rider above stops.
    map.createPane('stops').style.zIndex = '650'
    map.createPane('rider').style.zIndex = '700'

    const Locate = L.Control.extend({
      onAdd() {
        const bar = L.DomUtil.create('div', 'leaflet-bar leaflet-control')
        const button = L.DomUtil.create('a', 'map-locate', bar)
        button.href = '#'
        button.role = 'button'
        button.title = 'Center on me'
        button.setAttribute('aria-label', 'Center the map on my position')
        button.textContent = 'ME'
        L.DomEvent.disableClickPropagation(bar)
        L.DomEvent.on(button, 'click', (event) => {
          L.DomEvent.preventDefault(event)
          const u = userRef.current
          if (u) map.setView([u.lat, u.lon], Math.max(map.getZoom(), 15))
        })
        locateRef.current = button
        return bar
      },
    })
    new Locate({ position: 'topleft' }).addTo(map)

    layerRef.current = L.layerGroup().addTo(map)
    mapRef.current = map
    const onResize = () => map.invalidateSize()
    window.addEventListener('resize', onResize)
    setTimeout(onResize, 50)
    return () => {
      window.removeEventListener('resize', onResize)
      map.remove()
      mapRef.current = null
      layerRef.current = null
      locateRef.current = null
      hasFittedRef.current = false
    }
  }, [])

  useEffect(() => {
    userRef.current = user ?? null
    const button = locateRef.current
    if (button) {
      button.classList.toggle('leaflet-disabled', !user)
      button.setAttribute('aria-disabled', user ? 'false' : 'true')
    }
  }, [user])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !focusUser || !user) return
    map.setView([user.lat, user.lon], 15, { animate: false })
    hasFittedRef.current = true
    // Only re-center when the request is made, not on every GPS update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusUser])

  useEffect(() => {
    const map = mapRef.current
    const group = layerRef.current
    if (!map || !group) return
    group.clearLayers()

    const bounds = L.latLngBounds([])

    if (points.length >= 2) {
      const latlngs = points.map((p) => [p.lat, p.lon] as [number, number])
      const line = L.polyline(latlngs, { color: '#111', weight: 6, interactive: false })
      line.addTo(group)
      addRouteDirectionArrows(group, points, stops)
      const first = points[0]!
      const last = points[points.length - 1]!
      L.marker([first.lat, first.lon], { icon: endIcon('S'), interactive: false, pane: 'stops' }).addTo(group)
      L.marker([last.lat, last.lon], { icon: endIcon('F'), interactive: false, pane: 'stops' }).addTo(group)
      bounds.extend(line.getBounds())
    }

    for (const stop of stops) {
      const hours = stop.type === 'grocery' ? openingState(stop.openingHours, now) : null
      const closed = hours?.status === 'closed'
      const marker = L.marker([stop.lat, stop.lon], {
        pane: 'stops',
        icon: stopIcon(stop, closed),
        title: `${stop.name} · ${stop.type}${closed ? ' · closed' : ''} · km ${stop.alongKm.toFixed(1)}`,
        alt: stop.name,
      })
      if (onStopClick) {
        marker.on('click', () => onStopClick(stop))
      } else {
        const hoursLine = hours ? `<br/>${escapeHtml(hours.label)}` : ''
        marker.bindPopup(
          `<b>${escapeHtml(stop.name)}</b><br/>${stop.type} · km ${stop.alongKm.toFixed(1)}${hoursLine}`,
        )
      }
      marker.addTo(group)
      bounds.extend([stop.lat, stop.lon])
    }

    if (user) {
      youPulseMarker(user.lat, user.lon, 'rider').addTo(group)
      bounds.extend([user.lat, user.lon])
    }

    if (!hasFittedRef.current) {
      if (focusUser && user) {
        map.setView([user.lat, user.lon], 15, { animate: false })
      } else if (bounds.isValid()) {
        map.fitBounds(bounds.pad(0.12), { animate: false })
      } else {
        map.setView([48.86, 2.34], 12, { animate: false })
      }
      hasFittedRef.current = true
    }
    setTimeout(() => map.invalidateSize(), 50)
  }, [points, stops, user, focusUser, now, onStopClick])

  return (
    <div className="flex flex-col gap-1">
      <div ref={wrapRef} className={className ?? 'h-64 w-full border-4 border-black'} />
      <p className="m-0 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-bold" aria-hidden>
        <span className="inline-flex items-center gap-1">
          <span className="stop-pin stop-pin--water stop-pin--sm">W</span> Water
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="stop-pin stop-pin--grocery stop-pin--sm">G</span> Grocery
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="stop-pin stop-pin--closed stop-pin--grocery stop-pin--sm">G</span> Closed
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="route-end route-end--start route-end--sm">S</span>/
          <span className="route-end route-end--finish route-end--sm">F</span> Start / finish
        </span>
      </p>
    </div>
  )
}
