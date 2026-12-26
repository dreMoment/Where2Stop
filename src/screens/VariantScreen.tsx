import { useEffect, useMemo, useState } from 'react'
import { BigButton, Facts, TopBar } from '../components/BigButton'
import { MapView } from '../components/MapView'
import { StopList } from '../components/StopList'
import { StopFilters, type StopFilter } from '../components/StopFilters'
import { StopMapModal } from '../components/StopMapModal'
import { formatKm, withAlong } from '../geo'
import type { Stage, Stop, Variant } from '../types'

export function VariantScreen({
  stage,
  variant,
  onBack,
  searching,
  onActivate,
  onSearchStops,
  onDelete,
}: {
  stage: Stage
  variant: Variant
  onBack: () => void
  /** A stop search is running, so another can't start. */
  searching: boolean
  onActivate: () => void
  onSearchStops: () => void
  onDelete: () => void
}) {
  const [filter, setFilter] = useState<StopFilter>('all')
  // Phones start with the stop list in view; wider screens show the map straight away.
  const [showMap, setShowMap] = useState(
    () => typeof window === 'undefined' || window.matchMedia('(min-width: 640px)').matches,
  )
  const [now, setNow] = useState(() => new Date())
  const [selectedStop, setSelectedStop] = useState<Stop | null>(null)
  const track = useMemo(() => withAlong(variant.points), [variant.points])
  const water = variant.stops.filter((s) => s.type === 'water').length
  const grocery = variant.stops.filter((s) => s.type === 'grocery').length

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30000)
    return () => window.clearInterval(id)
  }, [])

  const isActive = stage.activeVariantId === variant.id

  return (
    <div className="flex flex-col gap-3 p-3 pb-10 lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-6">
      <div className="lg:col-span-2">
        <TopBar backLabel={stage.name} onBack={onBack} />
      </div>
      <div className="flex flex-col gap-3 lg:sticky lg:top-24">
        <div>
          {isActive && (
            <span className="mb-1 inline-block bg-black px-2 py-0.5 text-sm font-black text-white">
              ACTIVE ROUTE
            </span>
          )}
          <h1 tabIndex={-1} className="m-0 text-3xl font-black leading-tight outline-none">
            {variant.name}
          </h1>
          <p className="m-0 mt-1 text-lg font-bold">
            <Facts items={[formatKm(variant.distanceKm), `${water} water`, `${grocery} grocery`]} />
          </p>
          <p className="m-0 mt-1 text-base font-semibold text-neutral-700">
            {variant.fetchedAt ? `Stops saved ${formatSavedAt(variant.fetchedAt)}` : 'Stops not fetched yet'}
            <span className="block break-all">
              {variant.source === 'strava' ? 'Imported from Strava' : `File: ${variant.filename}`}
            </span>
          </p>
        </div>
        {!isActive && (
          <BigButton tone="dark" onClick={onActivate}>
            SET AS ACTIVE ROUTE
          </BigButton>
        )}

        {variant.fetchError && (
          <p className="m-0 border-4 border-[#991b1b] bg-[#fee2e2] p-3 text-lg font-bold text-[#7f1d1d]" role="alert">
            Could not find stops for this route: {variant.fetchError}
          </p>
        )}

        <BigButton size="md" disabled={searching} onClick={onSearchStops}>
          {searching ? 'SEARCHING…' : 'SEARCH STOPS AGAIN'}
        </BigButton>

        <BigButton
          size="md"
          className="mt-2"
          onClick={() => setShowMap((v) => !v)}
          aria-expanded={showMap}
        >
          <span className="flex items-center justify-between gap-3">
            <span>{showMap ? 'HIDE MAP' : 'SHOW MAP'}</span>
            <span aria-hidden>{showMap ? '▲' : '▼'}</span>
          </span>
        </BigButton>
        {showMap && !selectedStop && (
          <MapView
            className="h-80 w-full border-4 border-black lg:h-[60vh]"
            points={variant.points}
            stops={variant.stops}
            now={now}
            onStopClick={setSelectedStop}
          />
        )}
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="m-0 mt-3 text-2xl font-black lg:mt-0">Stops along the route</h2>
        <StopFilters value={filter} onChange={setFilter} />

        <StopList
          stops={variant.stops}
          filter={filter}
          now={now}
          track={track}
          emptyText={
            variant.fetchedAt
              ? 'No stops of this type within reach of the route.'
              : 'No stops yet. They are found automatically when a GPX is added, and stay on this phone.'
          }
          onStopClick={setSelectedStop}
        />

        <div className="mt-6 border-t-4 border-black pt-4">
          <button
            type="button"
            onClick={() => {
              if (
                window.confirm(
                  `Delete “${variant.name}”? Its saved GPX and stops will be removed from this phone.`,
                )
              ) {
                onDelete()
              }
            }}
            className="min-h-12 cursor-pointer border-4 border-[#991b1b] bg-white px-4 text-base font-black text-[#991b1b] active:translate-y-px"
          >
            DELETE THIS VARIANT
          </button>
        </div>
      </div>

      {selectedStop && (
        <StopMapModal
          stop={selectedStop}
          others={variant.stops}
          points={variant.points}
          locate={false}
          now={now}
          onClose={() => setSelectedStop(null)}
        />
      )}
    </div>
  )
}

function formatSavedAt(ms: number): string {
  return new Date(ms).toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}
