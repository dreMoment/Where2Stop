import { useEffect, useMemo, useRef, useState } from 'react'
import { BigButton, TopBar } from '../components/BigButton'
import { MapView } from '../components/MapView'
import { StopCard, StopList } from '../components/StopList'
import { StopFilters, type StopFilter } from '../components/StopFilters'
import { StopMapModal } from '../components/StopMapModal'
import { formatKm, nearestOnTrack, withAlong, type LocatedPoint } from '../geo'
import {
  beepOffRoute,
  ensureNotifyPermission,
  notifyOffRoute,
  vibrateOffRoute,
  vibrateOnRoute,
} from '../notify'
import {
  GPS_ON_TRACK_M,
  OFF_ROUTE_M,
  isBehind,
  nextAheadN,
  reachKm,
  visibleStops,
} from '../reach'
import type { Stage, Stop, Variant } from '../types'

/** How often ride mode re-reads the device GPS while watching. */
const GPS_REFRESH_MS = 3000
/** Need this many consecutive off-route GPS samples before alerting. */
const OFF_ROUTE_CONFIRM = 1
/** Re-alert while still off route (vibrate + beep + notification). */
const OFF_ROUTE_REALERT_MS = 20000
/** Hero cards: next water / grocery candidates ahead on the route. */
const NEXT_AHEAD_COUNT = 3
/** Without a new fix for this long, distances are flagged as based on an old position. */
const STALE_FIX_S = 60

export function RideScreen({
  stage,
  variant,
  onBack,
  onChangeVariant,
}: {
  stage: Stage
  variant: Variant
  onBack: () => void
  onChangeVariant: (variantId: string) => void
}) {
  const [filter, setFilter] = useState<StopFilter>('all')
  const [showMap, setShowMap] = useState(false)
  const [gps, setGps] = useState<{ lat: number; lon: number } | null>(null)
  const [gpsError, setGpsError] = useState<string | null>(null)
  const [watching, setWatching] = useState(false)
  const [now, setNow] = useState(() => new Date())
  const [fakeGps, setFakeGps] = useState(false)
  const [alertsMuted, setAlertsMuted] = useState(false)
  const [selectedStop, setSelectedStop] = useState<Stop | null>(null)
  const [lastFixAt, setLastFixAt] = useState<number | null>(null)
  const [gpsBlocked, setGpsBlocked] = useState(false)
  const [showAllAhead, setShowAllAhead] = useState(false)
  const [showVariantPicker, setShowVariantPicker] = useState(false)
  const [focusRider, setFocusRider] = useState(false)
  const mapRef = useRef<HTMLDivElement>(null)
  const offStreak = useRef(0)
  const wasOff = useRef(false)
  const lastAlertAt = useRef(0)
  const alertsMutedRef = useRef(false)

  useEffect(() => {
    alertsMutedRef.current = alertsMuted
  }, [alertsMuted])

  const track = useMemo(() => withAlong(variant.points), [variant.points])

  const along = useMemo(() => {
    if (!gps || track.length === 0) return null
    return nearestOnTrack(track, gps.lat, gps.lon)
  }, [gps, track])

  const offRoute = Boolean(watching && along && along.distM > OFF_ROUTE_M)

  const fromKm = along ? along.alongKm : 0
  const nextWaters = nextAheadN(variant.stops, 'water', fromKm, NEXT_AHEAD_COUNT)
  const nextGroceries = nextAheadN(variant.stops, 'grocery', fromKm, NEXT_AHEAD_COUNT)

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30000)
    return () => window.clearInterval(id)
  }, [])

  useEffect(() => {
    const apply = (lat: number, lon: number) => {
      localStorage.setItem('fakeGps', `${lat},${lon}`)
      setFakeGps(true)
      setGps({ lat, lon })
      setLastFixAt(Date.now())
      setGpsError(null)
      setWatching(true)
    }
    window.fakeGps = apply
    const stored = localStorage.getItem('fakeGps')
    if (stored) {
      const [lat, lon] = stored.split(',').map(Number)
      if (Number.isFinite(lat) && Number.isFinite(lon)) apply(lat, lon)
    }
    return () => {
      delete window.fakeGps
    }
  }, [])

  useEffect(() => {
    if (!watching || fakeGps || !navigator.geolocation) return
    const options: PositionOptions = {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 20000,
    }
    const refresh = () => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setGps({ lat: pos.coords.latitude, lon: pos.coords.longitude })
          setLastFixAt(Date.now())
          setGpsError(null)
          setGpsBlocked(false)
        },
        (err) => {
          setGpsError(gpsErrorText(err))
          setGpsBlocked(err.code === err.PERMISSION_DENIED)
        },
        options,
      )
    }
    refresh()
    const id = window.setInterval(refresh, GPS_REFRESH_MS)
    return () => window.clearInterval(id)
  }, [watching, fakeGps])

  useEffect(() => {
    if (!watching) {
      offStreak.current = 0
      wasOff.current = false
      lastAlertAt.current = 0
      return
    }
    if (!along) return

    if (along.distM <= OFF_ROUTE_M) {
      offStreak.current = 0
      if (wasOff.current) {
        wasOff.current = false
        setAlertsMuted(false)
        vibrateOnRoute()
      }
      return
    }

    offStreak.current += 1
    if (offStreak.current < OFF_ROUTE_CONFIRM) return

    const first = !wasOff.current
    wasOff.current = true

    if (alertsMutedRef.current) return
    const nowMs = Date.now()
    if (!first && nowMs - lastAlertAt.current < OFF_ROUTE_REALERT_MS) return
    lastAlertAt.current = nowMs
    vibrateOffRoute()
    beepOffRoute()
    notifyOffRoute(along.distM)
  }, [along, watching])

  function muteAlerts(muted: boolean) {
    setAlertsMuted(muted)
    if (muted || !offRoute || !along) return
    lastAlertAt.current = Date.now()
    vibrateOffRoute()
    beepOffRoute()
    notifyOffRoute(along.distM)
  }

  function toggleGps() {
    if (watching) {
      setWatching(false)
      setFakeGps(false)
      setGps(null)
      setGpsError(null)
      setGpsBlocked(false)
      setLastFixAt(null)
      setAlertsMuted(false)
      localStorage.removeItem('fakeGps')
      return
    }
    if (!navigator.geolocation) {
      setGpsError('This device has no GPS. Distances are from the stage start.')
      return
    }
    setGpsError(null)
    setWatching(true)
    void ensureNotifyPermission()
  }

  const fixAgeS = lastFixAt != null ? Math.max(0, (now.getTime() - lastFixAt) / 1000) : null
  const stale = !fakeGps && fixAgeS != null && fixAgeS > STALE_FIX_S
  const gpsState: { label: string; className: string } | null = !watching
    ? null
    : gpsBlocked
      ? { label: 'GPS BLOCKED', className: 'border-[#991b1b] bg-[#fee2e2] text-[#7f1d1d]' }
      : !gps
        ? { label: 'LOCATING…', className: 'border-black bg-[#fef9c3] text-black' }
        : stale
          ? {
              label: `LAST FIX ${Math.round((fixAgeS ?? 0) / 60)} MIN AGO`,
              className: 'border-[#b45309] bg-[#fef3c7] text-[#78350f]',
            }
          : fakeGps
            ? { label: 'SIMULATED GPS', className: 'border-black bg-white text-black' }
            : { label: 'GPS LIVE', className: 'border-[#166534] bg-[#dcfce7] text-[#14532d]' }

  const heroIds = new Set([nextWaters[0]?.osmId, nextGroceries[0]?.osmId].filter(Boolean))
  const later = [...nextWaters.slice(1), ...nextGroceries.slice(1)].sort(
    (a, b) => a.alongKm - b.alongKm,
  )
  const aheadCount = visibleStops(variant.stops, filter, fromKm).filter(
    (stop) => !isBehind(stop, fromKm),
  ).length
  const passed = visibleStops(variant.stops, filter, fromKm).some((stop) => isBehind(stop, fromKm))

  function openMap(focus: boolean) {
    setFocusRider(focus)
    setShowMap(true)
    window.setTimeout(() => mapRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 50)
  }

  return (
    <div className="flex flex-col gap-3 p-3 pb-10">
      <TopBar
        backLabel={stage.name}
        onBack={onBack}
        right={
          <button
            type="button"
            onClick={toggleGps}
            className={`min-h-14 shrink-0 cursor-pointer border-4 border-black px-3 text-lg font-black active:translate-y-px ${
              watching ? 'bg-white text-black' : 'bg-black text-white'
            }`}
          >
            {watching ? 'STOP GPS' : 'START GPS'}
          </button>
        }
      />

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="m-0 line-clamp-2 text-2xl font-black leading-tight">{variant.name}</h1>
          {stage.variants.length > 1 && (
            <button
              type="button"
              onClick={() => setShowVariantPicker((v) => !v)}
              aria-expanded={showVariantPicker}
              className="mt-1 min-h-11 cursor-pointer border-0 bg-transparent p-0 text-base font-black underline underline-offset-4"
            >
              {showVariantPicker ? 'Keep this variant' : `Switch variant (${stage.variants.length})`}
            </button>
          )}
        </div>
        <p className="m-0 shrink-0 text-right font-black leading-none tabular-nums">
          <span className="block text-3xl">{along ? formatKm(along.alongKm) : '0 km'}</span>
          <span className="mt-1 block text-base text-neutral-700">of {formatKm(variant.distanceKm)}</span>
        </p>
      </div>

      {showVariantPicker && stage.variants.length > 1 && (
        <label className="flex flex-col gap-1 text-base font-black">
          Ride a different variant
          <select
            className="min-h-14 border-4 border-black bg-white px-3 text-lg font-bold"
            value={variant.id}
            onChange={(e) => {
              onChangeVariant(e.target.value)
              setShowVariantPicker(false)
            }}
          >
            {stage.variants.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {gpsState && (
        <p
          className={`m-0 inline-flex self-start border-2 px-2 py-1 text-sm font-black ${gpsState.className}`}
          role="status"
        >
          {gpsState.label}
        </p>
      )}
      {gpsError && (
        <p className="m-0 border-4 border-[#991b1b] bg-[#fee2e2] p-3 text-lg font-bold text-[#7f1d1d]" role="alert">
          {gpsError}
        </p>
      )}
      {!watching && !gpsError && (
        <p className="m-0 text-base font-bold text-neutral-700">
          GPS is off, so distances count from the stage start.
        </p>
      )}
      {stale && (
        <p className="m-0 text-base font-bold text-[#78350f]">
          Distances use your last known position.
        </p>
      )}
      {along && along.distM > GPS_ON_TRACK_M && (
        <p className="m-0 text-base font-bold">
          GPS is {formatKm(along.distM / 1000)} from this route · using the nearest point
        </p>
      )}

      {offRoute && along && (
        <div
          className="off-route-banner border-4 border-black bg-[#9f1239] p-4 text-white"
          role="alert"
          aria-live="assertive"
        >
          <div className="text-3xl font-black leading-none">OFF ROUTE</div>
          <p className="m-0 mt-2 text-xl font-bold">
            {formatKm(along.distM / 1000)} from the track
            {alertsMuted ? ' · alerts muted' : ''}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <BigButton size="md" tone="plain" className="text-center" onClick={() => openMap(true)}>
              SHOW ROUTE
            </BigButton>
            <BigButton
              size="md"
              tone="plain"
              className="text-center"
              onClick={() => muteAlerts(!alertsMuted)}
            >
              {alertsMuted ? 'UNMUTE' : 'MUTE'}
            </BigButton>
          </div>
        </div>
      )}

      <NextHero
        title="Next water"
        stop={nextWaters[0]}
        fromKm={fromKm}
        now={now}
        track={track}
        user={gps}
        onStopClick={setSelectedStop}
      />
      <NextHero
        title="Next grocery"
        stop={nextGroceries[0]}
        fromKm={fromKm}
        now={now}
        track={track}
        user={gps}
        onStopClick={setSelectedStop}
      />

      {later.length > 0 && (
        <section aria-label="Coming up after that">
          <h2 className="m-0 mb-1 text-lg font-black text-neutral-800">After that</h2>
          <ul className="m-0 flex list-none flex-col p-0">
            {later.map((stop) => (
              <li key={stop.osmId}>
                <button
                  type="button"
                  onClick={() => setSelectedStop(stop)}
                  className="flex min-h-12 w-full cursor-pointer items-center gap-3 border-0 border-b-2 border-black/20 bg-transparent px-0 text-left"
                >
                  <span className="w-20 shrink-0 text-lg font-black tabular-nums">
                    {formatKm(reachKm(stop, fromKm))}
                  </span>
                  <span
                    aria-hidden
                    className={`h-3 w-3 shrink-0 ${stop.type === 'water' ? 'bg-[#1d4ed8]' : 'bg-[#15803d]'}`}
                  />
                  <span className="min-w-0 flex-1 truncate text-base font-bold">
                    <span className="sr-only">{stop.type}: </span>
                    {stop.name}
                  </span>
                  <span aria-hidden className="text-lg font-black">
                    →
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div ref={mapRef} className="scroll-mt-24">
        <BigButton
          size="md"
          onClick={() => (showMap ? setShowMap(false) : openMap(false))}
          aria-expanded={showMap}
        >
          {showMap ? 'HIDE MAP' : 'SHOW MAP'}
        </BigButton>
      </div>
      {showMap && !selectedStop && (
        <MapView
          className="h-96 w-full border-4 border-black"
          points={variant.points}
          stops={variant.stops}
          user={gps}
          focusUser={focusRider}
          now={now}
          onStopClick={setSelectedStop}
        />
      )}

      <BigButton
        size="md"
        onClick={() => setShowAllAhead((v) => !v)}
        aria-expanded={showAllAhead}
      >
        {showAllAhead ? 'HIDE STOP LIST' : `ALL STOPS AHEAD (${aheadCount})`}
      </BigButton>
      {showAllAhead && (
        <>
          <StopFilters value={filter} onChange={setFilter} />
          <StopList
            stops={variant.stops.filter((stop) => !heroIds.has(stop.osmId) || filter !== 'all')}
            filter={filter}
            fromKm={fromKm}
            section="ahead"
            now={now}
            track={track}
            user={gps}
            onStopClick={setSelectedStop}
          />
          {passed && (
            <>
              <h2 className="m-0 mt-3 text-xl font-black text-neutral-700">Just passed (last 3 km)</h2>
              <StopList
                stops={variant.stops}
                filter={filter}
                fromKm={fromKm}
                section="behind"
                now={now}
                track={track}
                user={gps}
                emptyText=""
                onStopClick={setSelectedStop}
              />
            </>
          )}
        </>
      )}

      {selectedStop && (
        <StopMapModal
          stop={selectedStop}
          points={variant.points}
          user={gps}
          now={now}
          onClose={() => setSelectedStop(null)}
        />
      )}
    </div>
  )
}

function gpsErrorText(err: GeolocationPositionError): string {
  if (err.code === err.PERMISSION_DENIED) {
    return 'Location is blocked for this app. Allow location in your browser settings to see distances from you.'
  }
  if (err.code === err.POSITION_UNAVAILABLE) {
    return 'No GPS fix yet. Keep the phone under open sky; distances use your last known point.'
  }
  return 'GPS is slow to respond. Still trying…'
}

function NextHero({
  title,
  stop,
  fromKm,
  now,
  track,
  user,
  onStopClick,
}: {
  title: string
  stop: Stop | undefined
  fromKm: number
  now: Date
  track: LocatedPoint[]
  user: { lat: number; lon: number } | null
  onStopClick: (stop: Stop) => void
}) {
  return (
    <section className="flex flex-col gap-1" aria-label={title}>
      <h2 className="m-0 mt-1 text-xl font-black">{title}</h2>
      {stop ? (
        <StopCard
          stop={stop}
          fromKm={fromKm}
          now={now}
          huge
          track={track}
          user={user}
          onClick={onStopClick}
        />
      ) : (
        <p className="m-0 border-4 border-dashed border-black p-3 text-xl font-black">
          None ahead on this route
        </p>
      )}
    </section>
  )
}
