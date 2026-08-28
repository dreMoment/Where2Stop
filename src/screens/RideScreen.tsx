import { useEffect, useMemo, useRef, useState } from 'react'
import { BigButton } from '../components/BigButton'
import { MapView } from '../components/MapView'
import { StopCard, StopList } from '../components/StopList'
import { StopMapModal } from '../components/StopMapModal'
import { formatKm, nearestOnTrack, withAlong } from '../geo'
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
  nextAheadN,
} from '../reach'
import type { Stage, Stop, StopType, Variant } from '../types'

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
  const [filter, setFilter] = useState<'all' | StopType>('all')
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
        (err) => setGpsError(err.message || 'GPS failed'),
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
      setAlertsMuted(false)
      localStorage.removeItem('fakeGps')
      return
    }
    if (!navigator.geolocation) {
      setGpsError('No GPS on this device.')
      return
    }
    setGpsError(null)
    setWatching(true)
    void ensureNotifyPermission()
  }

  return (
    <div className="flex flex-col gap-3 p-3 pb-10">
      <BigButton onClick={onBack}>← {stage.name.toUpperCase()}</BigButton>
      <h1 className="text-3xl font-black m-0 leading-none">RIDE</h1>
      <p className="text-lg font-black m-0">{variant.name}</p>

      {stage.variants.length > 1 && (
        <label className="flex flex-col gap-1 text-lg font-bold">
          Variant
          <select
            className="min-h-16 text-xl font-bold border-4 border-black px-3 bg-white"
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

      <BigButton tone={watching ? 'warn' : 'dark'} onClick={toggleGps}>
        {watching ? 'STOP GPS' : 'START GPS'}
      </BigButton>
      {gpsError && <p className="text-lg font-bold text-red-800 m-0">{gpsError}</p>}
      {offRoute && along && (
        <div
          className="off-route-banner border-4 border-black bg-[#9f1239] text-white p-4"
          role="alert"
          aria-live="assertive"
        >
          <div className="text-3xl font-black leading-none">OFF ROUTE</div>
          <p className="text-xl font-bold m-0 mt-2">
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
      {along && (
        <p className="text-xl font-black m-0">
          {fakeGps ? 'FAKE GPS · ' : ''}
          {along.distM > GPS_ON_TRACK_M
            ? `GPS is ${formatKm(along.distM / 1000)} off this track — using nearest point`
            : `You are at ${formatKm(along.alongKm)} of ${formatKm(variant.distanceKm)}`}
        </p>
      )}
      {!watching && (
        <p className="text-lg font-bold m-0">GPS off — distances are from the stage start.</p>
      )}

      <h2 className="text-2xl font-black m-0 mt-2">Next water ahead</h2>
      {nextWaters.length === 0 && (
        <div className="border-4 border-black bg-[#1d4ed8] text-white p-4">
          <div className="text-3xl font-black">None ahead</div>
        </div>
      )}
      {nextWaters.map((stop) => (
        <StopCard
          key={stop.osmId}
          stop={stop}
          fromKm={fromKm}
          now={now}
          huge
          track={track}
          user={gps}
          onClick={setSelectedStop}
        />
      ))}

      <h2 className="text-2xl font-black m-0 mt-2">Next grocery stores</h2>
      {nextGroceries.length === 0 && (
        <div className="border-4 border-black bg-[#15803d] text-white p-4">
          <div className="text-3xl font-black">None ahead</div>
        </div>
      )}
      {nextGroceries.map((stop) => (
        <StopCard
          key={stop.osmId}
          stop={stop}
          fromKm={fromKm}
          now={now}
          huge
          track={track}
          user={gps}
          onClick={setSelectedStop}
        />
      ))}

      <BigButton onClick={() => setShowMap((v) => !v)}>
        {showMap ? 'HIDE MAP' : 'SHOW MAP'}
      </BigButton>
      {showMap && !selectedStop && (
        <MapView
          className="h-72 w-full border-4 border-black"
          points={variant.points}
          stops={variant.stops}
          segments={stage.segments}
          user={gps}
          now={now}
          onStopClick={setSelectedStop}
        />
      )}

      <div className="grid grid-cols-3 gap-2">
        <BigButton className="min-h-14 text-lg px-2" tone={filter === 'all' ? 'dark' : 'plain'} onClick={() => setFilter('all')}>
          ALL
        </BigButton>
        <BigButton className="min-h-14 text-lg px-2" tone={filter === 'water' ? 'water' : 'plain'} onClick={() => setFilter('water')}>
          WATER
        </BigButton>
        <BigButton className="min-h-14 text-lg px-2" tone={filter === 'grocery' ? 'grocery' : 'plain'} onClick={() => setFilter('grocery')}>
          GROCERY
        </BigButton>
      </div>
      <h2 className="text-2xl font-black m-0">Upcoming</h2>
      <StopList
        stops={variant.stops}
        filter={filter}
        fromKm={fromKm}
        now={now}
        track={track}
        user={gps}
        onStopClick={setSelectedStop}
      />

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
