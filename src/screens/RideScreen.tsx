import { useEffect, useMemo, useRef, useState } from 'react'
import { BigButton, TopBar } from '../components/BigButton'
import { MapView } from '../components/MapView'
import { StopCard, StopList, StopTypeTag } from '../components/StopList'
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
          setGpsError(null)
        },
        (err) => setGpsError(gpsErrorText(err)),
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

  const locating = watching && !gps && !gpsError
  const positionLine = along
    ? along.distM > GPS_ON_TRACK_M
      ? `GPS is ${formatKm(along.distM / 1000)} from this route · using the nearest point`
      : null
    : null

  return (
    <div className="flex flex-col gap-3 p-3 pb-10">
      <TopBar
        backLabel={stage.name}
        onBack={onBack}
        right={
          <button
            type="button"
            onClick={toggleGps}
            aria-pressed={watching}
            className={`min-h-14 shrink-0 cursor-pointer border-4 border-black px-3 text-lg font-black active:translate-y-px ${
              watching ? 'bg-[#15803d] text-white' : 'bg-black text-white'
            }`}
          >
            {watching ? 'GPS ON' : 'START GPS'}
          </button>
        }
      />

      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="m-0 text-sm font-black uppercase tracking-wide text-neutral-700">
            Riding{fakeGps ? ' · simulated GPS' : ''}
          </p>
          <h1 className="m-0 truncate text-2xl font-black leading-tight">{variant.name}</h1>
        </div>
        <p className="m-0 shrink-0 text-right font-black leading-none tabular-nums">
          <span className="block text-3xl">{along ? formatKm(along.alongKm) : '0 km'}</span>
          <span className="block text-base text-neutral-700">of {formatKm(variant.distanceKm)}</span>
        </p>
      </div>

      {locating && (
        <p className="m-0 border-4 border-black bg-[#fef9c3] p-3 text-lg font-bold" role="status">
          Finding your position… keep the phone under open sky.
        </p>
      )}
      {gpsError && (
        <p className="m-0 border-4 border-[#991b1b] bg-[#fee2e2] p-3 text-lg font-bold text-[#7f1d1d]" role="alert">
          {gpsError}
        </p>
      )}
      {!watching && !gpsError && (
        <p className="m-0 text-base font-bold text-neutral-700">
          GPS is off · distances are from the stage start. Tap START GPS when you ride.
        </p>
      )}
      {positionLine && <p className="m-0 text-base font-bold">{positionLine}</p>}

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
          <BigButton
            className="mt-3 min-h-14 text-lg"
            tone="plain"
            onClick={() => muteAlerts(!alertsMuted)}
          >
            {alertsMuted ? 'UNMUTE ALERTS' : 'MUTE ALERTS'}
          </BigButton>
        </div>
      )}

      <NextSection
        title="Next water"
        type="water"
        stops={nextWaters}
        fromKm={fromKm}
        now={now}
        track={track}
        user={gps}
        onStopClick={setSelectedStop}
      />
      <NextSection
        title="Next grocery"
        type="grocery"
        stops={nextGroceries}
        fromKm={fromKm}
        now={now}
        track={track}
        user={gps}
        onStopClick={setSelectedStop}
      />

      <BigButton className="mt-2 min-h-14 text-lg" onClick={() => setShowMap((v) => !v)}>
        {showMap ? 'HIDE MAP' : 'SHOW MAP'}
      </BigButton>
      {showMap && !selectedStop && (
        <MapView
          className="h-80 w-full border-4 border-black"
          points={variant.points}
          stops={variant.stops}
          user={gps}
          now={now}
          onStopClick={setSelectedStop}
        />
      )}

      <h2 className="m-0 mt-3 text-2xl font-black">All stops ahead</h2>
      <StopFilters value={filter} onChange={setFilter} />
      <StopList
        stops={variant.stops}
        filter={filter}
        fromKm={fromKm}
        section="ahead"
        now={now}
        track={track}
        user={gps}
        onStopClick={setSelectedStop}
      />
      {visibleStops(variant.stops, filter, fromKm).some((stop) => isBehind(stop, fromKm)) && (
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

      {stage.variants.length > 1 && (
        <label className="mt-4 flex flex-col gap-1 text-base font-black">
          Switch route variant
          <select
            className="min-h-14 border-4 border-black bg-white px-3 text-lg font-bold"
            value={variant.id}
            onChange={(e) => onChangeVariant(e.target.value)}
          >
            {stage.variants.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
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

function NextSection({
  title,
  type,
  stops,
  fromKm,
  now,
  track,
  user,
  onStopClick,
}: {
  title: string
  type: 'water' | 'grocery'
  stops: Stop[]
  fromKm: number
  now: Date
  track: LocatedPoint[]
  user: { lat: number; lon: number } | null
  onStopClick: (stop: Stop) => void
}) {
  const [first, ...rest] = stops
  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <h2 className="m-0 mt-2 flex items-center gap-2 text-2xl font-black">
        <StopTypeTag type={type} />
        {title}
      </h2>
      {first ? (
        <StopCard
          stop={first}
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
      {rest.length > 0 && (
        <p className="m-0 text-lg font-bold">
          Then:{' '}
          {rest.map((stop, index) => (
            <span key={stop.osmId}>
              {index > 0 ? ' · ' : ''}
              <button
                type="button"
                onClick={() => onStopClick(stop)}
                className="min-h-11 cursor-pointer border-0 bg-transparent p-0 font-black underline underline-offset-4"
              >
                {formatKm(reachKm(stop, fromKm))}
              </button>{' '}
              <span className="font-semibold text-neutral-700">{stop.name}</span>
            </span>
          ))}
        </p>
      )}
    </section>
  )
}
