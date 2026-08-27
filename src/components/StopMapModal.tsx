import { useEffect, useRef, useState } from 'react'
import * as L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { formatKm } from '../geo'
import { openingState } from '../hours'
import { fetchRoute, formatDuration } from '../route'
import type { Stop } from '../types'
import { BigButton } from './BigButton'

type Props = {
  stop: Stop
  user?: { lat: number; lon: number } | null
  now?: Date
  onClose: () => void
}

export function StopMapModal({ stop, user: userProp, now, onClose }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const [gpsUser, setGpsUser] = useState<{ lat: number; lon: number } | null>(null)
  const [locating, setLocating] = useState(userProp == null)
  const [locError, setLocError] = useState<string | null>(null)
  const [routeInfo, setRouteInfo] = useState<{
    distanceM: number
    durationS: number | null
    source: 'osrm' | 'direct'
  } | null>(null)
  const [loadingRoute, setLoadingRoute] = useState(false)
  const hours = openingState(stop.openingHours, now)
  const stopColor = stop.type === 'water' ? '#1d4ed8' : '#15803d'
  const user = userProp ?? gpsUser

  useEffect(() => {
    if (userProp) {
      setLocating(false)
      return
    }
    if (!navigator.geolocation) {
      setLocating(false)
      setLocError('No GPS on this device.')
      return
    }
    let cancelled = false
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (cancelled) return
        setGpsUser({ lat: pos.coords.latitude, lon: pos.coords.longitude })
        setLocError(null)
        setLocating(false)
      },
      (err) => {
        if (cancelled) return
        setLocError(err.message || 'Could not get your location.')
        setLocating(false)
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 },
    )
    return () => {
      cancelled = true
    }
  }, [userProp])

  useEffect(() => {
    const el = wrapRef.current
    if (!el || mapRef.current) return
    const map = L.map(el, { zoomControl: true, attributionControl: true })
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map)
    mapRef.current = map
    const onResize = () => map.invalidateSize()
    window.addEventListener('resize', onResize)
    setTimeout(onResize, 50)
    return () => {
      window.removeEventListener('resize', onResize)
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    let cancelled = false

    map.eachLayer((layer) => {
      if (layer instanceof L.TileLayer) return
      map.removeLayer(layer)
    })

    const bounds = L.latLngBounds([])
    const group = L.layerGroup().addTo(map)

    const stopMarker = L.circleMarker([stop.lat, stop.lon], {
      radius: 16,
      color: '#111',
      weight: 4,
      fillColor: stopColor,
      fillOpacity: 1,
    })
      .bindPopup(
        `<b>${escapeHtml(stop.name)}</b><br/>${stop.type === 'water' ? 'WATER' : 'GROCERY'}`,
        { autoClose: false, closeOnClick: false },
      )
      .addTo(group)
    bounds.extend([stop.lat, stop.lon])

    if (user) {
      L.circleMarker([user.lat, user.lon], {
        radius: 14,
        color: '#111',
        weight: 4,
        fillColor: '#facc15',
        fillOpacity: 1,
      })
        .bindPopup('You', { autoClose: false, closeOnClick: false })
        .addTo(group)
        .openPopup()
      bounds.extend([user.lat, user.lon])
      stopMarker.openPopup()

      setLoadingRoute(true)
      setRouteInfo(null)
      void fetchRoute(user, stop).then((route) => {
        if (cancelled || !mapRef.current) return
        L.polyline(
          route.points.map((p) => [p.lat, p.lon] as [number, number]),
          {
            color: route.source === 'osrm' ? '#2563eb' : '#6b7280',
            weight: 6,
            dashArray: route.source === 'direct' ? '8 8' : undefined,
            opacity: 0.9,
          },
        ).addTo(group)
        setRouteInfo({
          distanceM: route.distanceM,
          durationS: route.durationS,
          source: route.source,
        })
        setLoadingRoute(false)
        const routeBounds = L.latLngBounds(route.points.map((p) => [p.lat, p.lon]))
        if (routeBounds.isValid()) {
          // Prefer a readable stop zoom when GPS is unrealistically far (e.g. desktop testing).
          if (route.distanceM > 80_000) {
            map.setView([stop.lat, stop.lon], 15)
            stopMarker.openPopup()
          } else {
            map.fitBounds(routeBounds.pad(0.18))
          }
        }
        setTimeout(() => map.invalidateSize(), 50)
      })
    } else {
      map.setView([stop.lat, stop.lon], 15)
      stopMarker.openPopup()
      setLoadingRoute(false)
      setRouteInfo(null)
    }

    setTimeout(() => map.invalidateSize(), 50)

    return () => {
      cancelled = true
    }
  }, [stop, user, stopColor])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const farAway = routeInfo != null && routeInfo.distanceM > 80_000

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-white"
      role="dialog"
      aria-modal="true"
      aria-label={`Map to ${stop.name}`}
    >
      <div className="flex flex-col gap-2 p-3 border-b-4 border-black shrink-0">
        <BigButton onClick={onClose}>← CLOSE MAP</BigButton>
        <h2 className="text-2xl font-black m-0 leading-tight">{stop.name}</h2>
        <p className="text-lg font-bold m-0">
          {stop.type === 'water' ? 'WATER' : 'GROCERY'} · {hours.label}
        </p>
        {locating && <p className="text-lg font-semibold m-0">Getting your location…</p>}
        {locError && !user && (
          <p className="text-lg font-bold text-red-800 m-0">{locError}</p>
        )}
        {user && loadingRoute && (
          <p className="text-lg font-semibold m-0">Loading route…</p>
        )}
        {user && routeInfo && !loadingRoute && (
          <p className="text-xl font-black m-0">
            {formatKm(routeInfo.distanceM / 1000)}
            {routeInfo.durationS != null && ` · ~${formatDuration(routeInfo.durationS)}`}
            {routeInfo.source === 'direct' && ' · straight line (offline)'}
          </p>
        )}
        {farAway && (
          <p className="text-base font-bold text-amber-900 m-0">
            GPS is far from this stop — map centered on the stop. Yellow = you, colored = destination.
          </p>
        )}
        {!user && !locating && (
          <p className="text-lg font-semibold m-0">
            Enable GPS to see your location and route.
          </p>
        )}
      </div>
      <div ref={wrapRef} className="flex-1 min-h-0 w-full" />
    </div>
  )
}

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}
