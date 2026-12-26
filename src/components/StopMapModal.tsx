import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import * as L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { haversineM, nearestOnTrack, withAlong } from '../geo'
import { openingState } from '../hours'
import { youPulseMarker } from '../leafletYou'
import { osmTileLayer } from '../map'
import { StopTypeTag } from './StopList'
import { addRouteDirectionArrows } from '../leafletRoute'
import { stopIcon } from '../leafletStops'
import { detourText, kindText } from '../stopText'
import { Facts } from './BigButton'
import { useFocusTrap } from '../hooks/useFocusTrap'
import { useBackToClose } from '../hooks/useBackToClose'
import type { Stop, TrackPoint } from '../types'

type Props = {
  stop: Stop
  points: TrackPoint[]
  user?: { lat: number; lon: number } | null
  now?: Date
  onClose: () => void
  /** Ask for the device location. Off on planning screens. */
  locate?: boolean
  /** Other stops on the route, drawn small and faded for context. */
  others?: Stop[]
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

export function StopMapModal({
  stop,
  points,
  user: userProp,
  locate = true,
  others = [],
  now,
  onClose,
}: Props) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  useFocusTrap(dialogRef)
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
    others: Stop[]
  }>({ stop, points, user: userProp ?? null, others })

  const closeViaHistory = useBackToClose(onClose)
  const requestClose = useCallback(() => {
    if (performance.now() - openedAtRef.current < OPEN_GRACE_MS) return
    closeViaHistory()
  }, [closeViaHistory])

  const [headerPx, setHeaderPx] = useState(0)
  const [gpsUser, setGpsUser] = useState<{ lat: number; lon: number } | null>(null)
  const [locating, setLocating] = useState(
    () => locate && userProp == null && typeof navigator !== 'undefined' && !!navigator.geolocation,
  )
  const [locError, setLocError] = useState<string | null>(() =>
    !locate || userProp || (typeof navigator !== 'undefined' && navigator.geolocation)
      ? null
      : 'This device has no GPS, so only the stop is shown.',
  )
  const track = useMemo(() => withAlong(points), [points])

  const hours = stop.type === 'grocery' ? openingState(stop.openingHours, now) : null
  const user = userProp ?? gpsUser

  const statusLine =
    locating
      ? 'Finding your location…'
      : locError && !user
        ? locError
        : !user && locate
          ? 'Turn on GPS to see yourself on the map.'
          : null

  const drawMap = useCallback(() => {
    const map = mapRef.current
    const overlay = overlayRef.current
    if (!map || !overlay) return

    const { stop: s, points: pts, user: u, others: rest } = contextRef.current

    overlay.clearLayers()

    if (pts.length >= 2) {
      L.polyline(
        pts.map((p) => [p.lat, p.lon] as [number, number]),
        { color: '#111', weight: 6 },
      ).addTo(overlay)
    }

    addRouteDirectionArrows(overlay, pts, [s, ...rest])
    for (const other of rest) {
      if (other.osmId === s.osmId) continue
      L.marker([other.lat, other.lon], {
        icon: stopIcon(other, { passed: true }),
        interactive: false,
        keyboard: false,
      }).addTo(overlay)
    }
    const closedNow =
      s.type === 'grocery' && openingState(s.openingHours, new Date()).status === 'closed'
    L.marker([s.lat, s.lon], {
      icon: stopIcon(s, { closed: closedNow, big: true }),
      interactive: false,
      keyboard: false,
      zIndexOffset: 500,
    }).addTo(overlay)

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

    // Fit once per stop, and once more when the first GPS position arrives.
    const fitKey = `${s.osmId}:${u ? 'with-rider' : 'stop-only'}`
    if (fittedStopIdRef.current !== fitKey) {
      fitContext(map, pts, s, u)
      fittedStopIdRef.current = fitKey
    }
    scheduleMapRefresh(map)
  }, [])

  useLayoutEffect(() => {
    onCloseRef.current = onClose
    contextRef.current = { stop, points, user, others }
  }, [onClose, points, stop, user, others])

  useLayoutEffect(() => {
    openedAtRef.current = performance.now()
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialogRef.current?.focus({ preventScroll: true })
    // Make the screen behind the modal unreachable and stop it scrolling.
    const root = document.getElementById('root')
    const body = document.body
    const prevOverflow = body.style.overflow
    if (root) root.inert = true
    // Opened over the ride map sheet: that sheet must not take focus either.
    const sheet = document.querySelector<HTMLElement>('[data-map-sheet]')
    if (sheet) sheet.inert = true
    body.style.overflow = 'hidden'
    return () => {
      if (sheet) sheet.inert = false
      // A full-screen ride map underneath keeps the page inert.
      if (root && !document.querySelector('[data-map-sheet]')) root.inert = false
      if (!document.querySelector('[data-map-sheet]')) body.style.overflow = prevOverflow
      previous?.focus({ preventScroll: true })
    }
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
    if (userProp || !locate) return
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
        setLocError(
          err.code === err.PERMISSION_DENIED
            ? 'Location is blocked, so only the stop is shown.'
            : 'No GPS fix yet, so only the stop is shown.',
        )
        setLocating(false)
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 },
    )
    return () => {
      cancelled = true
      navigator.geolocation.clearWatch(id)
    }
  }, [userProp, locate])

  useEffect(() => {
    const el = wrapRef.current
    if (!el || mapRef.current) return

    let cancelled = false
    let resizeObserver: ResizeObserver | null = null
    let map: L.Map | null = null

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
      map?.remove()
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

  return createPortal(
    <div
      ref={dialogRef}
      className="fixed inset-0 z-[2000] bg-white outline-none"
      data-stop-map
      role="dialog"
      tabIndex={-1}
      aria-modal="true"
      aria-labelledby="stop-map-title"
    >
      <div
        ref={headerRef}
        className="safe-x safe-top absolute top-0 left-0 right-0 flex flex-col gap-1 border-b-4 border-black bg-white pb-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <StopTypeTag type={stop.type} />
            {hours && (
              <span className="text-base font-black">
                {hours.status === 'unknown' ? 'Hours unknown' : hours.label}
              </span>
            )}
          </div>
          <div className="flex shrink-0 gap-2">
            <a
              href={`https://www.google.com/maps/dir/?api=1&destination=${stop.lat},${stop.lon}&travelmode=bicycling`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-12 items-center border-4 border-black bg-white px-2 text-sm font-black text-black no-underline active:translate-y-px"
            >
              DIRECTIONS ↗
            </a>
            <button
              ref={closeRef}
              type="button"
              onClick={requestClose}
              className="min-h-12 cursor-pointer border-4 border-black bg-black px-3 text-base font-black text-white active:translate-y-px"
            >
              CLOSE
            </button>
          </div>
        </div>
        <h2 id="stop-map-title" className="m-0 text-2xl font-black leading-tight">
          {stop.name}
        </h2>
        {kindText(stop) && <p className="m-0 text-base font-black">{kindText(stop)}</p>}
        <p className="m-0 text-base font-bold">
          <Facts
            items={[
              `km ${stop.alongKm.toFixed(1)}`,
              detourText(stop, track).replace(/, (left|right) side$/, ''),
              detourText(stop, track).match(/(left|right) side$/)?.[0],
            ]}
          />
        </p>
        {hours?.raw && (
          <p className="m-0 break-words text-sm font-semibold text-neutral-700">Hours: {hours.raw}</p>
        )}
        {statusLine && (
          <p className="m-0 text-sm font-semibold text-neutral-700" aria-live="polite">
            {statusLine}
          </p>
        )}
      </div>
      <div
        ref={wrapRef}
        className="absolute left-0 right-0 bottom-0 bg-[#ddd]"
        style={{ top: headerPx > 0 ? headerPx : '9rem' }}
      />
    </div>,
    document.body,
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
    // Enough route either side to see where on the stage the stop is.
    let fromKm = stopSnap.alongKm - 3
    let toKm = stopSnap.alongKm + 3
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
