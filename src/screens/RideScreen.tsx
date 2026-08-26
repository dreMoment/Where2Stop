import { useEffect, useMemo, useState } from 'react'
import { BigButton } from '../components/BigButton'
import { MapView } from '../components/MapView'
import { StopList } from '../components/StopList'
import { formatKm, nearestOnTrack, withAlong } from '../geo'
import type { Stage, Stop, StopType, Variant } from '../types'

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

  const track = useMemo(() => withAlong(variant.points), [variant.points])

  const along = useMemo(() => {
    if (!gps || track.length === 0) return null
    return nearestOnTrack(track, gps.lat, gps.lon)
  }, [gps, track])

  const fromKm = along && along.distM < 2000 ? along.alongKm : undefined
  const nextWater = nextStop(variant.stops, 'water', fromKm ?? -1)
  const nextGrocery = nextStop(variant.stops, 'grocery', fromKm ?? -1)

  useEffect(() => {
    if (!watching || !navigator.geolocation) return
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        setGps({ lat: pos.coords.latitude, lon: pos.coords.longitude })
        setGpsError(null)
      },
      (err) => setGpsError(err.message || 'GPS failed'),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    )
    return () => navigator.geolocation.clearWatch(id)
  }, [watching])

  function toggleGps() {
    if (watching) {
      setWatching(false)
      return
    }
    if (!navigator.geolocation) {
      setGpsError('No GPS on this device.')
      return
    }
    setGpsError(null)
    setWatching(true)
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
      {along && (
        <p className="text-xl font-black m-0">
          {along.distM > 2000
            ? `GPS is ${formatKm(along.distM / 1000)} off this track`
            : `You are at ${formatKm(along.alongKm)} of ${formatKm(variant.distanceKm)}`}
        </p>
      )}

      <NextCard kind="WATER" stop={nextWater} fromKm={fromKm ?? 0} tone="water" />
      <NextCard kind="GROCERY" stop={nextGrocery} fromKm={fromKm ?? 0} tone="grocery" />

      <BigButton onClick={() => setShowMap((v) => !v)}>
        {showMap ? 'HIDE MAP' : 'SHOW MAP'}
      </BigButton>
      {showMap && (
        <MapView
          className="h-72 w-full border-4 border-black"
          points={variant.points}
          stops={variant.stops}
          segments={stage.segments}
          user={gps}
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
      <StopList stops={variant.stops} filter={filter} fromKm={fromKm} />
    </div>
  )
}

function nextStop(stops: Stop[], type: StopType, fromKm: number): Stop | undefined {
  return stops.find((s) => s.type === type && s.alongKm + 0.05 >= fromKm)
}

function NextCard({
  kind,
  stop,
  fromKm,
  tone,
}: {
  kind: string
  stop: Stop | undefined
  fromKm: number
  tone: 'water' | 'grocery'
}) {
  const bg = tone === 'water' ? 'bg-[#1d4ed8] text-white' : 'bg-[#15803d] text-white'
  if (!stop) {
    return (
      <div className={`border-4 border-black p-4 ${bg}`}>
        <div className="text-xl font-black">NEXT {kind}</div>
        <div className="text-3xl font-black mt-1">None ahead</div>
      </div>
    )
  }
  const ahead = Math.max(0, stop.alongKm - fromKm)
  return (
    <div className={`border-4 border-black p-4 ${bg}`}>
      <div className="text-xl font-black">NEXT {kind}</div>
      <div className="text-4xl font-black leading-none mt-1">{formatKm(ahead)}</div>
      <div className="text-2xl font-black mt-2">{stop.name}</div>
      <div className="text-lg font-bold">{formatKm(stop.alongKm)} along · {stop.distFromRouteM} m off</div>
    </div>
  )
}
