import { useEffect, useMemo, useRef, useState } from 'react'
import { BigButton, TopBar } from '../components/BigButton'
import { MapSheet } from '../components/MapSheet'
import { StopCard, StopList } from '../components/StopList'
import { StopFilters, type StopFilter } from '../components/StopFilters'
import { StopMapModal } from '../components/StopMapModal'
import { formatKm, nearestOnTrack, withAlong, type LocatedPoint } from '../geo'
import { openingState, type OpenState } from '../hours'
import { isBackup, isDoubtful } from '../food'
import { formatDist, kindText, stopGlyph } from '../stopText'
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
  closedOnArrival,
  comingUp,
  dryStretch,
  dryText,
  isBehind,
  nextAheadN,
  nextFood,
  reachKm,
  stateOnArrival,
  visibleStops,
} from '../reach'
import type { Stage, Stop, Variant } from '../types'

/** How often ride mode re-reads the device GPS while watching. */
const GPS_REFRESH_MS = 3000
/** Need this many consecutive off-route GPS samples before alerting. */
const OFF_ROUTE_CONFIRM = 1
/** Re-alert while still off route (vibrate + beep + notification). */
const OFF_ROUTE_REALERT_MS = 20000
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
  const headingRef = useRef<HTMLHeadingElement>(null)
  const [lastFixAt, setLastFixAt] = useState<number | null>(null)
  const [gpsBlocked, setGpsBlocked] = useState(false)
  const [showAllAhead, setShowAllAhead] = useState(false)
  const [showVariantPicker, setShowVariantPicker] = useState(false)
  const [focusRider, setFocusRider] = useState(false)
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
  // Every known tap, so a closer one is never hidden and "last water" is true.
  const allWater = useMemo(
    () => [...variant.stops.filter((stop) => stop.type === 'water'), ...variant.spareWater],
    [variant.stops, variant.spareWater],
  )
  const waterHero = nextAheadN(allWater, 'water', fromKm, 1)[0]
  const dry = useMemo(
    () => dryStretch(allWater, fromKm, variant.distanceKm),
    [allWater, fromKm, variant.distanceKm],
  )
  const mapStops = useMemo(
    () =>
      waterHero && !variant.stops.includes(waterHero)
        ? [...variant.stops, waterHero]
        : variant.stops,
    [variant.stops, waterHero],
  )
  const { main: groceryHero, backup: groceryBackup } = nextFood(variant.stops, fromKm, now)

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

  const isClosed = (stop: Stop) => closedOnArrival(stop, fromKm, now)
  /** Already shown above the "After that" list. */
  const heroIds = new Set<string | undefined>(
    [waterHero?.osmId, groceryHero?.osmId, groceryBackup?.osmId].filter(Boolean),
  )
  const later = comingUp(variant.stops, fromKm, now, heroIds)
  const groceryHeroUnknown =
    groceryHero != null && groceryHero.type === 'grocery' &&
    stateOnArrival(groceryHero, fromKm, now).status === 'unknown'
  const confirmedOpen = groceryHeroUnknown
    ? nextAheadN(variant.stops, 'grocery', fromKm, variant.stops.length).find(
        (stop) =>
          !isBackup(stop) &&
          reachKm(stop, fromKm) > reachKm(groceryHero!, fromKm) &&
          stateOnArrival(stop, fromKm, now).status === 'open',
      )
    : undefined
  const firstId =
    waterHero && groceryHero
      ? reachKm(waterHero, fromKm) <= reachKm(groceryHero, fromKm)
        ? waterHero.osmId
        : groceryHero.osmId
      : null
  // Say exactly what the big number measures: the detour is always included.
  const distanceLabel = !gps
    ? 'from the stage start, incl. detour'
    : offRoute
      ? 'along the route once back on it'
      : 'to reach, incl. detour'
  const savedOffline = variant.fetchedAt != null && !variant.fetchError
  const aheadCount = visibleStops(variant.stops, filter, fromKm).filter(
    (stop) => !isBehind(stop, fromKm),
  ).length
  const passed = visibleStops(variant.stops, filter, fromKm).some((stop) => isBehind(stop, fromKm))

  const focusPoints = useMemo(
    () => [waterHero, groceryHero].filter((stop): stop is Stop => stop != null),
    // Stable while the hero stops stay the same.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [waterHero?.osmId, groceryHero?.osmId],
  )

  function openMap(focus: boolean) {
    setFocusRider(focus)
    setShowMap(true)
  }

  return (
    <div className="flex flex-col gap-3 p-3 pb-10">
      <TopBar
        backLabel="BACK"
        onBack={onBack}
        right={
          <>
          <button
            type="button"
            onClick={() => openMap(false)}
            className="min-h-14 w-20 shrink-0 cursor-pointer border-4 border-black bg-white text-center text-lg font-black active:translate-y-px"
          >
            MAP
          </button>
          <button
            type="button"
            onClick={toggleGps}
            className={`min-h-14 w-[8.5rem] shrink-0 cursor-pointer border-4 border-black text-center text-lg font-black active:translate-y-px ${
              watching ? 'bg-white text-black' : 'bg-black text-white'
            }`}
          >
            {watching ? 'STOP GPS' : 'START GPS'}
          </button>
          </>
        }
      />

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="m-0 flex flex-wrap items-center gap-x-2 text-sm font-black uppercase tracking-wide text-neutral-700">
            <span className="whitespace-nowrap">{stage.name}</span>
            <span
              className={`whitespace-nowrap ${savedOffline ? 'text-[#14532d]' : 'text-[#991b1b]'}`}
            >
              {savedOffline ? '✓ Offline ready' : '! Stops not saved'}
            </span>
          </p>
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="m-0 line-clamp-2 text-xl font-black leading-tight outline-none"
          >
            {variant.name}
          </h1>
          {stage.variants.length > 1 && (
            <button
              type="button"
              onClick={() => setShowVariantPicker((v) => !v)}
              aria-expanded={showVariantPicker}
              className="min-h-11 cursor-pointer whitespace-nowrap border-0 bg-transparent p-0 text-left text-base font-black underline underline-offset-4"
            >
              {showVariantPicker ? 'KEEP THIS VARIANT' : `SWITCH VARIANT (${stage.variants.length})`}
            </button>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1 text-right">
          <p className="m-0 font-black leading-none tabular-nums">
            <span className={`block text-3xl ${along ? '' : 'text-neutral-500'}`}>
              {along ? formatKm(along.alongKm) : '— km'}
            </span>
            <span className="mt-1 block text-sm text-neutral-700">of {formatKm(variant.distanceKm)}</span>
          </p>
          {gpsState && (
            <p
              className={`m-0 border-2 px-2 py-0.5 text-xs font-black ${gpsState.className}`}
              role="status"
            >
              {gpsState.label}
            </p>
          )}
        </div>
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

      {gpsError && (
        <p className="m-0 border-4 border-[#991b1b] bg-[#fee2e2] p-3 text-lg font-bold text-[#7f1d1d]" role="alert">
          {gpsError}
        </p>
      )}
      {!watching && !gpsError && (
        <p className="m-0 text-base font-bold text-neutral-700">
          GPS off · distances count from the stage start.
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
          className="off-route-banner flex items-center gap-2 border-4 border-black bg-[#9f1239] p-2 pl-3 text-white"
          role="alert"
          aria-live="assertive"
        >
          <div className="min-w-0 flex-1">
            <div className="text-xl font-black leading-none">OFF ROUTE</div>
            <div className="mt-1 text-lg font-black leading-tight tabular-nums">
              {formatDist(along.distM / 1000)} back to the track
            </div>
            {alertsMuted && <div className="text-sm font-bold">Alerts muted</div>}
          </div>
          <button
            type="button"
            onClick={() => openMap(true)}
            className="min-h-14 w-[5.5rem] shrink-0 cursor-pointer border-4 border-black bg-white text-center text-sm font-black leading-tight text-black active:translate-y-px"
          >
            SHOW ME
          </button>
          <button
            type="button"
            onClick={() => muteAlerts(!alertsMuted)}
            className="min-h-14 w-[5.5rem] shrink-0 cursor-pointer border-4 border-black bg-white text-center text-base font-black text-black active:translate-y-px"
          >
            {alertsMuted ? 'UNMUTE' : 'MUTE'}
          </button>
        </div>
      )}
      {/* Fixed order (water, then grocery) so the layout can be learned; the nearer one is marked. */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-3">
          <NextHero
            title="Next water"
            tag="NEXT WATER"
            badge={firstId && firstId === waterHero?.osmId ? 'NEXT UP' : undefined}
            distanceLabel={distanceLabel}
            stop={waterHero}
            notice={dry && waterHero ? dryText(dry, waterHero, fromKm) : undefined}
            fromKm={fromKm}
            now={now}
            track={track}
            user={gps}
            onStopClick={setSelectedStop}
          />
        </div>
        <div className="flex flex-col gap-3">
          <NextHero
            title="Next grocery"
            tag="NEXT GROCERY"
            badge={firstId && firstId === groceryHero?.osmId ? 'NEXT UP' : undefined}
            distanceLabel={distanceLabel}
            stop={groceryHero}
            fromKm={fromKm}
            now={now}
            track={track}
            user={gps}
            onStopClick={setSelectedStop}
          />
          {confirmedOpen && (
            <button
              type="button"
              onClick={() => setSelectedStop(confirmedOpen)}
              className="-mt-1 min-h-11 cursor-pointer border-0 bg-transparent p-0 text-left text-base font-bold"
            >
              Hours unknown there · next one open when you arrive:{' '}
              <span className="font-black underline underline-offset-4">
                {confirmedOpen.name} ({formatDist(reachKm(confirmedOpen, fromKm))})
              </span>
            </button>
          )}
          {groceryBackup && (
            <button
              type="button"
              onClick={() => setSelectedStop(groceryBackup)}
              className="-mt-1 min-h-11 cursor-pointer border-0 bg-transparent p-0 text-left text-base font-bold"
            >
              Backup only ·{' '}
              <span className="font-black underline underline-offset-4">
                {groceryBackup.name} ({formatDist(reachKm(groceryBackup, fromKm))})
              </span>{' '}
              · {kindText(groceryBackup)}
            </button>
          )}
        </div>
      </div>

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
                  <span className="min-w-[4.75rem] shrink-0 whitespace-nowrap text-right text-lg font-black tabular-nums">
                    {formatDist(reachKm(stop, fromKm))}
                  </span>
                  <span
                    aria-hidden
                    className={`stop-pin stop-pin--sm stop-pin--${stop.type} ${
                      isClosed(stop) ? 'stop-pin--closed' : isDoubtful(stop) ? 'stop-pin--doubtful' : ''
                    }`}
                  >
                    {stopGlyph(stop)}
                  </span>
                  <span className="line-clamp-2 min-w-0 flex-1 text-base font-bold leading-tight">
                    <span className="sr-only">{stop.type}: </span>
                    {/* One line each, so a long name can't push the kind out of view. */}
                    <span className={kindText(stop) ? 'block truncate' : ''}>{stop.name}</span>
                    {kindText(stop) && (
                      <span className="block truncate text-sm font-semibold text-neutral-700">
                        {kindText(stop)}
                      </span>
                    )}
                  </span>
                  {stop.type === 'grocery' && (
                    <HoursBadge
                      hours={openingState(stop.openingHours, now)}
                      closedThen={isClosed(stop)}
                    />
                  )}
                  <span aria-hidden className="text-lg font-black">
                    →
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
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
            stops={variant.stops}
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

      {showMap && (
        <MapSheet
          title={stage.name}
          points={variant.points}
          stops={mapStops}
          user={gps}
          focusUser={focusRider}
          focusPoints={focusPoints}
          fromKm={gps ? fromKm : undefined}
          now={now}
          next={[waterHero, groceryHero]
            .filter((stop): stop is Stop => stop != null)
            .sort((a, b) => reachKm(a, fromKm) - reachKm(b, fromKm))
            .map((stop) => ({ stop, distance: formatDist(reachKm(stop, fromKm)) }))}
          status={
            offRoute && along ? (
              <div
                className="safe-x flex items-center gap-2 border-y-4 border-black bg-[#9f1239] py-1.5 text-white"
                role="alert"
              >
                <span className="min-w-0 flex-1 text-base font-black">
                  OFF ROUTE · {formatDist(along.distM / 1000)} back to the track
                  {alertsMuted ? ' · muted' : ''}
                </span>
                <button
                  type="button"
                  onClick={() => muteAlerts(!alertsMuted)}
                  className="min-h-11 shrink-0 cursor-pointer border-4 border-black bg-white px-2 text-sm font-black text-black"
                >
                  {alertsMuted ? 'UNMUTE' : 'MUTE'}
                </button>
              </div>
            ) : gpsState ? (
              <p className={`safe-x m-0 border-y-2 py-1 text-sm font-black ${gpsState.className}`} role="status">
                {gpsState.label}
                {stale ? ' · distances use your last known position' : ''}
              </p>
            ) : (
              <p className="safe-x m-0 border-y-2 border-black bg-neutral-100 py-1 text-sm font-black" role="status">
                GPS OFF · distances from the stage start
              </p>
            )
          }
          onStopClick={setSelectedStop}
          onClose={() => setShowMap(false)}
        />
      )}
      {selectedStop && (
        <StopMapModal
          stop={selectedStop}
          others={variant.stops}
          points={variant.points}
          user={gps}
          now={now}
          onClose={() => setSelectedStop(null)}
        />
      )}
    </div>
  )
}

/** Open or closed at a glance, with the time left on its own line. */
function HoursBadge({ hours, closedThen }: { hours: OpenState; closedThen: boolean }) {
  if (hours.status === 'unknown') return null
  if (closedThen !== (hours.status === 'closed')) {
    return (
      <span
        className={`shrink-0 whitespace-nowrap border-2 border-black px-1.5 py-0.5 text-center text-xs font-black uppercase leading-tight ${
          closedThen ? 'bg-black text-white' : 'bg-white text-black'
        }`}
      >
        {closedThen ? 'Closed' : 'Open'} <span className="block">on arrival</span>
      </span>
    )
  }
  const closed = hours.status === 'closed'
  const wait = closed ? hours.opensIn : hours.closesIn
  return (
    <span
      className={`shrink-0 whitespace-nowrap border-2 border-black px-1.5 py-0.5 text-center text-xs font-black uppercase leading-tight ${
        closed ? 'bg-black text-white' : 'bg-white text-black'
      }`}
    >
      {wait ? (
        <>
          {closed ? 'Opens in' : 'Closes in'} <span className="block">{wait}</span>
        </>
      ) : closed ? (
        'Closed'
      ) : (
        'Open'
      )}
    </span>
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
  tag,
  badge,
  distanceLabel,
  notice,
  stop,
  fromKm,
  now,
  track,
  user,
  onStopClick,
}: {
  title: string
  tag: string
  badge?: string
  distanceLabel: string
  notice?: string
  stop: Stop | undefined
  fromKm: number
  now: Date
  track: LocatedPoint[]
  user: { lat: number; lon: number } | null
  onStopClick: (stop: Stop) => void
}) {
  return (
    <section aria-label={title}>
      {stop ? (
        <StopCard
          stop={stop}
          tagLabel={tag}
          badge={badge}
          distanceLabel={distanceLabel}
          notice={notice}
          fromKm={fromKm}
          now={now}
          huge
          track={track}
          user={user}
          onClick={onStopClick}
        />
      ) : (
        <p className="m-0 border-4 border-dashed border-black p-3 text-xl font-black">
          {title}: none ahead on this route
        </p>
      )}
    </section>
  )
}
