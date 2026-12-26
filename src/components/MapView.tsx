import { useEffect, useRef } from 'react'
import * as L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { openingState } from '../hours'
import { addRouteDirectionArrows } from '../leafletRoute'
import { youPulseMarker } from '../leafletYou'
import { escapeHtml, osmTileLayer } from '../map'
import { endIcon, stopIcon } from '../leafletStops'
import type { Stop, TrackPoint } from '../types'

type Props = {
  points: TrackPoint[]
  stops: Stop[]
  user?: { lat: number; lon: number } | null
  /** Frame the map tightly around the rider. Re-applied whenever it turns on. */
  focusUser?: boolean
  /** With a rider position, the first view frames the rider plus these points. */
  focusPoints?: Array<{ lat: number; lon: number }>
  /** Rider's km along the route: stops before it are drawn faded. */
  fromKm?: number
  /** Fill the parent's height (full-screen sheet) instead of a fixed box. */
  fill?: boolean
  /** Distance chips for highlighted stops, keyed by osmId. */
  chips?: Record<string, string>
  /** Show the symbol legend under the map (default true). */
  showLegend?: boolean
  className?: string
  now?: Date
  onStopClick?: (stop: Stop) => void
}

export function MapView({
  points,
  stops,
  user,
  focusUser = false,
  focusPoints,
  fromKm,
  fill = false,
  chips,
  showLegend = true,
  className,
  now,
  onStopClick,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.LayerGroup | null>(null)
  const userRef = useRef<{ lat: number; lon: number } | null>(null)
  const locateRef = useRef<HTMLAnchorElement | null>(null)
  const routeBoundsRef = useRef<L.LatLngBounds | null>(null)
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
        const whole = L.DomUtil.create('a', 'map-locate', bar)
        whole.href = '#'
        whole.role = 'button'
        whole.title = 'Show the whole route'
        whole.setAttribute('aria-label', 'Show the whole route')
        whole.textContent = 'ALL'
        L.DomEvent.on(whole, 'click', (event) => {
          L.DomEvent.preventDefault(event)
          const bounds = routeBoundsRef.current
          if (bounds?.isValid()) map.fitBounds(bounds.pad(0.08))
        })
        return bar
      },
    })
    new Locate({ position: 'topleft' }).addTo(map)

    layerRef.current = L.layerGroup().addTo(map)
    mapRef.current = map
    // Below zoom 13 the lettered pins collide; CSS turns them into dots.
    const syncOverview = () => el.classList.toggle('map-overview', map.getZoom() < 13)
    map.on('zoomend', syncOverview)
    map.whenReady(syncOverview)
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
    // Only offer "centre on me" once there is a position to centre on.
    if (button) button.style.display = user ? '' : 'none'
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
      // White casing keeps the route visible against busy tiles and pins.
      L.polyline(latlngs, { color: '#fff', weight: 11, interactive: false, opacity: 0.9 }).addTo(group)
      const line = L.polyline(latlngs, { color: '#111', weight: 6, interactive: false })
      line.addTo(group)
      addRouteDirectionArrows(group, points, stops)
      const first = points[0]!
      const last = points[points.length - 1]!
      L.marker([first.lat, first.lon], {
        icon: endIcon('S'),
        interactive: false,
        keyboard: false,
        pane: 'stops',
        zIndexOffset: -500,
      }).addTo(group)
      L.marker([last.lat, last.lon], {
        icon: endIcon('F'),
        interactive: false,
        keyboard: false,
        pane: 'stops',
        zIndexOffset: -500,
      }).addTo(group)
      bounds.extend(line.getBounds())
    }

    for (const stop of stops) {
      const hours = stop.type === 'grocery' ? openingState(stop.openingHours, now) : null
      const closed = hours?.status === 'closed'
      const unknownHours = hours?.status === 'unknown'
      const passed = fromKm != null && stop.alongKm + 0.05 < fromKm
      const marker = L.marker([stop.lat, stop.lon], {
        pane: 'stops',
        icon: stopIcon(stop, { closed, unknownHours, passed, chip: chips?.[stop.osmId] }),
        zIndexOffset: chips?.[stop.osmId] ? 300 : passed ? -200 : 0,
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
    routeBoundsRef.current = bounds

    if (user) {
      youPulseMarker(user.lat, user.lon, 'rider').addTo(group)
      bounds.extend([user.lat, user.lon])
    }

    if (!hasFittedRef.current) {
      if (focusUser && user) {
        map.setView([user.lat, user.lon], 15, { animate: false })
      } else if (user && focusPoints && focusPoints.length > 0) {
        const near = L.latLngBounds([[user.lat, user.lon]])
        for (const p of focusPoints) near.extend([p.lat, p.lon])
        map.fitBounds(near, { animate: false, maxZoom: 15, padding: [36, 36] })
      } else if (bounds.isValid()) {
        map.fitBounds(bounds, { animate: false, padding: [28, 28] })
      } else {
        map.setView([48.86, 2.34], 12, { animate: false })
      }
      hasFittedRef.current = true
    }
    setTimeout(() => map.invalidateSize(), 50)
  }, [points, stops, user, focusUser, focusPoints, fromKm, chips, now, onStopClick])

  return (
    <div className={`flex flex-col gap-1 ${fill ? 'h-full min-h-0' : ''}`}>
      <div
        ref={wrapRef}
        className={fill ? 'min-h-0 w-full flex-1 border-y-4 border-black' : (className ?? 'h-64 w-full border-4 border-black')}
      />
      <p
        className={`m-0 flex flex-wrap items-center gap-x-4 gap-y-1 text-base font-bold ${fill ? 'safe-x pt-1' : ''} ${showLegend ? '' : 'hidden'}`}
        aria-hidden
      >
        <span className="inline-flex items-center gap-1">
          <span className="stop-pin stop-pin--water stop-pin--sm stop-pin--legend">W</span> Water
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="stop-pin stop-pin--water stop-pin--doubtful stop-pin--sm stop-pin--legend">W</span> Not confirmed
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="stop-pin stop-pin--grocery stop-pin--sm stop-pin--legend">G</span> Grocery
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="stop-pin stop-pin--grocery stop-pin--sm stop-pin--legend">P</span> Petrol shop
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="stop-pin stop-pin--grocery stop-pin--doubtful stop-pin--sm stop-pin--legend">P</span>/
          <span className="stop-pin stop-pin--grocery stop-pin--doubtful stop-pin--sm stop-pin--legend">M</span> Backup only
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="stop-pin stop-pin--grocery stop-pin--closed stop-pin--sm stop-pin--legend">✕</span> Closed now
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="stop-pin stop-pin--grocery stop-pin--unknown stop-pin--sm stop-pin--legend">G</span> Hours unknown
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="route-end route-end--start route-end--sm">S</span>/
          <span className="route-end route-end--finish route-end--sm">F</span> Start / finish
        </span>
      </p>
    </div>
  )
}
