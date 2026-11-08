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
  /** Frame the map tightly around the rider instead of the whole route. */
  focusUser?: boolean
  className?: string
  now?: Date
  onStopClick?: (stop: Stop) => void
}

export function MapView({ points, stops, user, focusUser = false, className, now, onStopClick }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.LayerGroup | null>(null)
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
    // Stops sit above the route-direction arrows (markerPane is z 600).
    map.createPane('stops').style.zIndex = '650'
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
      hasFittedRef.current = false
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    const group = layerRef.current
    if (!map || !group) return
    group.clearLayers()

    const bounds = L.latLngBounds([])

    if (points.length >= 2) {
      const latlngs = points.map((p) => [p.lat, p.lon] as [number, number])
      const line = L.polyline(latlngs, { color: '#111', weight: 6 })
      line.addTo(group)
      addRouteDirectionArrows(group, points, stops)
      bounds.extend(line.getBounds())
    }

    for (const stop of stops) {
      const hours = stop.type === 'grocery' ? openingState(stop.openingHours, now) : null
      const closed = hours?.status === 'closed'
      const color = closed ? '#9ca3af' : stop.type === 'water' ? '#1d4ed8' : '#15803d'
      const marker = L.circleMarker([stop.lat, stop.lon], {
        pane: 'stops',
        radius: 11,
        color: '#111',
        weight: 3,
        fillColor: color,
        fillOpacity: closed ? 0.55 : 1,
      })
      const hoursLine = hours ? `<br/>${escapeHtml(hours.label)}` : ''
      if (onStopClick) {
        marker.on('click', () => onStopClick(stop))
      }
      marker.bindPopup(
        `<b>${escapeHtml(stop.name)}</b><br/>${stop.type} · ${stop.alongKm.toFixed(1)} km along${hoursLine}`,
      )
      marker.addTo(group)
      bounds.extend([stop.lat, stop.lon])
    }

    if (user) {
      youPulseMarker(user.lat, user.lon).addTo(group)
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

  return <div ref={wrapRef} className={className ?? 'h-64 w-full border-4 border-black'} />
}
