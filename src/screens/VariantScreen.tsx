import { useEffect, useMemo, useState } from 'react'
import { BigButton } from '../components/BigButton'
import { MapView } from '../components/MapView'
import { StopList } from '../components/StopList'
import { StopMapModal } from '../components/StopMapModal'
import { formatKm, withAlong } from '../geo'
import type { Stage, Stop, StopType, Variant } from '../types'

export function VariantScreen({
  stage,
  variant,
  online,
  fetching,
  progress,
  onBack,
  onFetch,
  onActivate,
}: {
  stage: Stage
  variant: Variant
  online: boolean
  fetching: boolean
  progress: string | null
  onBack: () => void
  onFetch: () => void
  onActivate: () => void
}) {
  const [filter, setFilter] = useState<'all' | StopType>('all')
  const [showMap, setShowMap] = useState(true)
  const [now, setNow] = useState(() => new Date())
  const [selectedStop, setSelectedStop] = useState<Stop | null>(null)
  const track = useMemo(() => withAlong(variant.points), [variant.points])
  const water = variant.stops.filter((s) => s.type === 'water').length
  const grocery = variant.stops.filter((s) => s.type === 'grocery').length

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30000)
    return () => window.clearInterval(id)
  }, [])

  return (
    <div className="flex flex-col gap-3 p-3 pb-10">
      <BigButton onClick={onBack}>← {stage.name.toUpperCase()}</BigButton>
      <h1 className="text-3xl font-black m-0 leading-tight">{variant.name}</h1>
      <p className="text-lg font-semibold m-0">
        {formatKm(variant.distanceKm)} · {variant.filename}
      </p>
      {stage.activeVariantId !== variant.id && (
        <BigButton tone="warn" onClick={onActivate}>
          SET AS ACTIVE VARIANT
        </BigButton>
      )}

      <BigButton tone="dark" disabled={!online || fetching} onClick={onFetch}>
        {fetching
          ? progress ?? 'FETCHING…'
          : online
            ? 'FETCH WATER + GROCERY (OSM)'
            : 'GO ONLINE TO FETCH STOPS'}
      </BigButton>
      {variant.fetchError && (
        <p className="text-lg font-bold text-red-800 m-0">{variant.fetchError}</p>
      )}
      {variant.fetchedAt && (
        <p className="text-base font-semibold m-0">
          Last fetch {new Date(variant.fetchedAt).toLocaleString()} · {water} water · {grocery} grocery
        </p>
      )}

      <BigButton onClick={() => setShowMap((v) => !v)}>
        {showMap ? 'HIDE MAP' : 'SHOW MAP'}
      </BigButton>
      {showMap && !selectedStop && (
        <MapView
          points={variant.points}
          stops={variant.stops}
          segments={stage.segments}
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

      {variant.stops.length === 0 && !variant.fetchedAt && (
        <p className="text-lg font-semibold">
          No stops yet. Fetch while you have signal. Results stay on this phone.
        </p>
      )}
      <StopList
        stops={variant.stops}
        filter={filter}
        now={now}
        track={track}
        onStopClick={setSelectedStop}
      />

      {selectedStop && (
        <StopMapModal
          stop={selectedStop}
          points={variant.points}
          now={now}
          onClose={() => setSelectedStop(null)}
        />
      )}
    </div>
  )
}
