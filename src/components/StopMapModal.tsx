import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import * as L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { haversineM, nearestOnTrack, withAlong } from '../geo'
import { openingState } from '../hours'
import { youPulseMarker } from '../leafletYou'
import { escapeHtml, osmTileLayer } from '../map'
import type { Stop, TrackPoint } from '../types'

type Props = {
  stop: Stop
  points: TrackPoint[]
  user?: { lat: number; lon: number } | null
  now?: Date
  onClose: () => void
}

const FAR_M = 50_000
const OPEN_GRACE_MS = 400

function refreshMap(map: L.Map) {
  const size = map.getSize()
  if (size.x <= 0 || size.y <= 0) return
  map.invalidateSize({ animate: false, pan: false })
  map.eachLayer((layer) => {
    if (layer instanceof L.TileLayer) layer.redraw()
  })
}

function scheduleMapRefresh(map: L.Map) {
  refreshMap(map)
  requestAnimationFrame(() => refreshMap(map))
  window.setTimeout(() => refreshMap(map), 300)
}

export function StopMapModal({ stop, points, user: userProp, now, onClose }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const headerRef = useRef<HTMLDivElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const overlayRef = useRef<L.LayerGroup | null>(null)
  const youRef = useRef<L.Marker | null>(null)
  const onCloseRef = useRef(onClose)
  const openedAtRef = useRef(0)
  /** Keep pan/zoom until the modal closes or a different stop is shown. */
  const fittedStopIdRef = useRef<string | null>(null)
  const contextRef = useRef<{
    stop: Stop
    points: TrackPoint[]
    user: { lat: number; lon: number } | null
  }>({ stop, points, user: userProp ?? null })

  const requestClose = useCallback(() => {
    if (performance.now() - openedAtRef.current < OPEN_GRACE_MS) return
    onCloseRef.current()
  }, [])

  const [headerPx, setHeaderPx] = useState(0)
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
  const user = userProp ?? gpsUser

  const statusLine =
    locating
      ? 'Getting your location…'
      : locError && !user
        ? locError
        : !user
          ? 'Enable GPS to see your location on the route.'
          : null

  const drawMap = useCallback(() => {
    const map = mapRef.current
    const overlay = overlayRef.current
    if (!map || !overlay) return

    const { stop: s, points: pts, user: u } = contextRef.current
    const color = s.type === 'water' ? '#1d4ed8' : '#15803d'

    overlay.clearLayers()

    if (pts.length >= 2) {
      L.polyline(
        pts.map((p) => [p.lat, p.lon] as [number, number]),
        { color: '#111', weight: 6 },
      ).addTo(overlay)
    }

    const marker = L.circleMarker([s.lat, s.lon], {
      radius: 16,
      color: '#111',
      weight: 4,
      fillColor: color,
      fillOpacity: 1,
    })
      .bindPopup(
        `<b>${escapeHtml(s.name)}</b><br/>${s.type === 'water' ? 'WATER' : 'GROCERY'}`,
        { autoClose: false, closeOnClick: false },
      )
      .addTo(overlay)

    if (u) {
      if (youRef.current) {
        youRef.current.setLatLng([u.lat, u.lon])
      } else {
        youRef.current = youPulseMarker(u.lat, u.lon).addTo(map)
      }
    } else {
      youRef.current?.remove()
      youRef.current = null
    }

    if (fittedStopIdRef.current !== s.osmId) {
      fitContext(map, pts, s, u)
      fittedStopIdRef.current = s.osmId
    }
    scheduleMapRefresh(map)
    window.setTimeout(() => marker.openPopup(), 0)
  }, [])

  useLayoutEffect(() => {
    onCloseRef.current = onClose
    contextRef.current = { stop, points, user }
  }, [onClose, points, stop, user])

  useLayoutEffect(() => {
    openedAtRef.current = performance.now()
    dialogRef.current?.focus({ preventScroll: true })
  }, [])

  useLayoutEffect(() => {
    const sync = () => {
      const next = headerRef.current?.offsetHeight ?? 0
      setHeaderPx(next)
      if (mapRef.current) scheduleMapRefresh(mapRef.current)
    }
    sync()
    const observer = new ResizeObserver(sync)
    if (headerRef.current) observer.observe(headerRef.current)
    window.addEventListener('resize', sync)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', sync)
    }
  }, [statusLine, stop.name, hours?.label])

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
      if (width < 32 || height < 120) {
        requestAnimationFrame(init)
        return
      }

      map = L.map(el, {
        zoomControl: true,
        attributionControl: true,
        fadeAnimation: false,
        zoomAnimation: false,
      })
      osmTileLayer({
        updateWhenIdle: false,
        keepBuffer: 4,
      }).addTo(map)
      overlayRef.current = L.layerGroup().addTo(map)
      mapRef.current = map

      onMapClick = () => {
        requestClose()
      }
      map.on('click', onMapClick)

      resizeObserver = new ResizeObserver(() => {
        if (mapRef.current) scheduleMapRefresh(mapRef.current)
      })
      resizeObserver.observe(el)

      const { stop: s } = contextRef.current
      map.setView([s.lat, s.lon], 15, { animate: false })
      drawMap()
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
      fittedStopIdRef.current = null
    }
  }, [drawMap, requestClose])

  useEffect(() => {
    drawMap()
  }, [drawMap, stop, points, user])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') requestClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [requestClose])

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-[2000] bg-white cursor-pointer"
      role="dialog"
      tabIndex={-1}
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
      <div
        ref={headerRef}
        className="absolute top-0 left-0 right-0 flex flex-col gap-2 p-3 border-b-4 border-black pointer-events-none bg-white"
      >
        <p className="text-lg font-black m-0">TAP ANYWHERE TO CLOSE</p>
        <h2 className="text-2xl font-black m-0 leading-tight">{stop.name}</h2>
        <p className="text-lg font-bold m-0">
          {stop.type === 'water' ? 'WATER' : 'GROCERY'}
          {hours ? ` · ${hours.label}` : ''}
        </p>
        <p
          className={`text-lg font-semibold m-0 min-h-[1.75rem] ${
            locError && !user ? 'font-bold text-red-800' : ''
          }`}
          aria-live="polite"
        >
          {statusLine ?? '\u00a0'}
        </p>
      </div>
      <div
        ref={wrapRef}
        className="absolute left-0 right-0 bottom-0 bg-[#ddd]"
        style={{ top: headerPx > 0 ? headerPx : '11rem' }}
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
    map.fitBounds(bounds.pad(0.2), { animate: false })
  } else {
    map.setView([stop.lat, stop.lon], 15, { animate: false })
  }
}
