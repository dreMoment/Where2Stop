import { useCallback, useEffect, useRef, useState } from 'react'
import * as L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { haversineM, nearestOnTrack, withAlong } from '../geo'
import { openingState } from '../hours'
import { youPulseMarker } from '../leafletYou'
import type { Stop, TrackPoint } from '../types'

type Props = {
  stop: Stop
  points: TrackPoint[]
  user?: { lat: number; lon: number } | null
  now?: Date
  onClose: () => void
}

const FAR_M = 50_000
/** Ignore close taps for this long after open (avoids ghost clicks from the opening tap). */
const OPEN_GRACE_MS = 400

function scheduleMapResize(map: L.Map) {
  map.invalidateSize()
  requestAnimationFrame(() => {
    map.invalidateSize()
    window.setTimeout(() => map.invalidateSize(), 150)
  })
}

export function StopMapModal({ stop, points, user: userProp, now, onClose }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const overlayRef = useRef<L.LayerGroup | null>(null)
  const youRef = useRef<L.Marker | null>(null)
  const fittedForUserRef = useRef(false)
  const onCloseRef = useRef(onClose)
  const openedAtRef = useRef(Date.now())
  onCloseRef.current = onClose

  const requestClose = useCallback(() => {
    if (Date.now() - openedAtRef.current < OPEN_GRACE_MS) return
    onCloseRef.current()
  }, [])
  const [gpsUser, setGpsUser] = useState<{ lat: number; lon: number } | null>(null)
  const [locating, setLocating] = useState(
    () => userProp == null && typeof navigator !== 'undefined' && !!navigator.geolocation,
  )
  const [locError, setLocError] = useState<string | null>(() =>
    userProp || (typeof navigator !== 'undefined' && navigator.geolocation)
      ? null
      : 'No GPS on this device.',
  )
  const hours = stop.type === 'grocery' ? openingState(stop.openingHours, now) : null
  const stopColor = stop.type === 'water' ? '#1d4ed8' : '#15803d'
  const user = userProp ?? gpsUser

  useEffect(() => {
    if (userProp) return
    if (!navigator.geolocation) return
    let cancelled = false
    const id = navigator.geolocation.watchPosition(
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
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 },
    )
    return () => {
      cancelled = true
      navigator.geolocation.clearWatch(id)
    }
  }, [userProp])

  useEffect(() => {
    const el = wrapRef.current
    if (!el || mapRef.current) return

    let cancelled = false
    let resizeObserver: ResizeObserver | null = null
    let map: L.Map | null = null
    let onMapClick: (() => void) | null = null

    const init = () => {
      if (cancelled || mapRef.current) return
      const { width, height } = el.getBoundingClientRect()
      if (width === 0 || height === 0) {
        requestAnimationFrame(init)
        return
      }

      map = L.map(el, { zoomControl: true, attributionControl: true })
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap',
      }).addTo(map)
      overlayRef.current = L.layerGroup().addTo(map)
      mapRef.current = map

      onMapClick = () => {
        if (Date.now() - openedAtRef.current < OPEN_GRACE_MS) return
        onCloseRef.current()
      }
      map.on('click', onMapClick)

      resizeObserver = new ResizeObserver(() => {
        if (!mapRef.current) return
        window.requestAnimationFrame(() => {
          if (mapRef.current) mapRef.current.invalidateSize()
        })
      })
      resizeObserver.observe(el)
      scheduleMapResize(map)
    }

    init()

    return () => {
      cancelled = true
      resizeObserver?.disconnect()
      if (map && onMapClick) {
        map.off('click', onMapClick)
        map.remove()
      }
      mapRef.current = null
      overlayRef.current = null
      youRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    const overlay = overlayRef.current
    if (!map || !overlay) return

    overlay.clearLayers()
    fittedForUserRef.current = false

    if (points.length >= 2) {
      L.polyline(
        points.map((p) => [p.lat, p.lon] as [number, number]),
        { color: '#111', weight: 6 },
      ).addTo(overlay)
    }

    L.circleMarker([stop.lat, stop.lon], {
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
      .addTo(overlay)
      .openPopup()

    fitContext(map, points, stop, null)
    scheduleMapResize(map)
  }, [stop, points, stopColor])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    if (!user) {
      youRef.current?.remove()
      youRef.current = null
      return
    }

    if (youRef.current) {
      youRef.current.setLatLng([user.lat, user.lon])
    } else {
      const marker = youPulseMarker(user.lat, user.lon).addTo(map)
      youRef.current = marker
    }

    if (!fittedForUserRef.current) {
      fitContext(map, points, stop, user)
      fittedForUserRef.current = true
      scheduleMapResize(map)
    }
  }, [user, points, stop])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [requestClose])

  return (
    <div
      className="fixed inset-0 z-[2000] flex flex-col bg-white cursor-pointer"
      role="dialog"
      aria-modal="true"
      aria-label={`Map of ${stop.name}. Tap anywhere to close.`}
      onClick={requestClose}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          requestClose()
        }
      }}
    >
      <div className="flex flex-col gap-2 p-3 border-b-4 border-black shrink-0 pointer-events-none">
        <p className="text-lg font-black m-0">TAP ANYWHERE TO CLOSE</p>
        <h2 className="text-2xl font-black m-0 leading-tight">{stop.name}</h2>
        <p className="text-lg font-bold m-0">
          {stop.type === 'water' ? 'WATER' : 'GROCERY'}
          {hours ? ` · ${hours.label}` : ''}
        </p>
        {locating && <p className="text-lg font-semibold m-0 min-h-[1.75rem]">Getting your location…</p>}
        {locError && !user && (
          <p className="text-lg font-bold text-red-800 m-0 min-h-[1.75rem]">{locError}</p>
        )}
        {!user && !locating && (
          <p className="text-lg font-semibold m-0 min-h-[1.75rem]">
            Enable GPS to see your location on the route.
          </p>
        )}
      </div>
      <div
        ref={wrapRef}
        className="flex-1 min-h-0 w-full"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      />
    </div>
  )
}

function fitContext(
  map: L.Map,
  points: TrackPoint[],
  stop: Stop,
  user: { lat: number; lon: number } | null,
) {
  const bounds = L.latLngBounds([[stop.lat, stop.lon]])
  const includeUser = user != null && haversineM(user, stop) < FAR_M
  if (includeUser && user) bounds.extend([user.lat, user.lon])

  if (points.length > 0) {
    const track = withAlong(points)
    const stopSnap = nearestOnTrack(track, stop.lat, stop.lon)
    let fromKm = stopSnap.alongKm - 1.5
    let toKm = stopSnap.alongKm + 1.5
    if (includeUser && user) {
      const userSnap = nearestOnTrack(track, user.lat, user.lon)
      fromKm = Math.min(userSnap.alongKm, stop.alongKm, stopSnap.alongKm) - 0.5
      toKm = Math.max(userSnap.alongKm, stop.alongKm, stopSnap.alongKm) + 0.5
    }
    for (const p of track) {
      if (p.alongKm >= fromKm && p.alongKm <= toKm) bounds.extend([p.lat, p.lon])
    }
  }

  if (bounds.isValid()) {
    map.fitBounds(bounds.pad(0.2))
  } else {
    map.setView([stop.lat, stop.lon], 15)
  }
}

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}
