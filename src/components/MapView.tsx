import { useEffect, useRef } from 'react'
import * as L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { openingState } from '../hours'
import type { MandatorySegment, Stop, TrackPoint } from '../types'

type Props = {
  points: TrackPoint[]
  stops: Stop[]
  segments?: MandatorySegment[]
  user?: { lat: number; lon: number } | null
  className?: string
  now?: Date
  onStopClick?: (stop: Stop) => void
}

export function MapView({ points, stops, segments = [], user, className, now, onStopClick }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.LayerGroup | null>(null)

  useEffect(() => {
    const el = wrapRef.current
    if (!el || mapRef.current) return
    const map = L.map(el, {
      zoomControl: true,
      attributionControl: true,
    })
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map)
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
      bounds.extend(line.getBounds())
    }

    for (const seg of segments) {
      if (seg.points.length < 2) continue
      const line = L.polyline(
        seg.points.map((p) => [p.lat, p.lon] as [number, number]),
        { color: '#dc2626', weight: 10, opacity: 0.85 },
      )
      line.addTo(group)
      bounds.extend(line.getBounds())
    }

    for (const stop of stops) {
      const hours = openingState(stop.openingHours, now)
      const closed = hours.status === 'closed'
      const color = closed ? '#9ca3af' : stop.type === 'water' ? '#1d4ed8' : '#15803d'
      const marker = L.circleMarker([stop.lat, stop.lon], {
        radius: 8,
        color: '#111',
        weight: 2,
        fillColor: color,
        fillOpacity: closed ? 0.55 : 1,
      })
      if (onStopClick) {
        marker.on('click', () => onStopClick(stop))
        marker.bindPopup(
          `<b>${escapeHtml(stop.name)}</b><br/>${stop.type} · ${stop.alongKm.toFixed(1)} km along<br/>${escapeHtml(hours.label)}<br/><em>Tap for route map</em>`,
        )
      } else {
        marker.bindPopup(
          `<b>${escapeHtml(stop.name)}</b><br/>${stop.type} · ${stop.alongKm.toFixed(1)} km along<br/>${escapeHtml(hours.label)}`,
        )
      }
      marker.addTo(group)
      bounds.extend([stop.lat, stop.lon])
    }

    if (user) {
      L.circleMarker([user.lat, user.lon], {
        radius: 10,
        color: '#111',
        weight: 3,
        fillColor: '#facc15',
        fillOpacity: 1,
      })
        .bindPopup('You')
        .addTo(group)
      bounds.extend([user.lat, user.lon])
    }

    if (bounds.isValid()) {
      map.fitBounds(bounds.pad(0.12))
    } else {
      map.setView([48.86, 2.34], 12)
    }
    setTimeout(() => map.invalidateSize(), 50)
  }, [points, stops, segments, user, now, onStopClick])

  return <div ref={wrapRef} className={className ?? 'h-64 w-full border-4 border-black'} />
}

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}
