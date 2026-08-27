import { useState } from 'react'
import { BigButton } from '../components/BigButton'
import { coversSegment } from '../geo'
import type { Race } from '../types'

export function HomeScreen({
  race,
  online,
  onOpenStage,
  onRide,
  onLoadSample,
  onReset,
  loadingSample,
}: {
  race: Race
  online: boolean
  onOpenStage: (stageId: string) => void
  onRide: (stageId: string) => void
  onLoadSample: () => void
  onReset: () => void
  loadingSample: boolean
}) {
  const [showHowTo, setShowHowTo] = useState(false)
  const hasAnyTrack = race.stages.some((s) => s.variants.length > 0)
  const rideStage =
    race.stages.find((s) => s.activeVariantId && s.variants.length > 0) ??
    race.stages.find((s) => s.variants.length > 0)

  return (
    <div className="flex flex-col gap-3 p-3 pb-10">
      <h1 className="text-4xl font-black leading-none m-0">Race stops</h1>
      <p className={`text-xl font-black m-0 ${online ? 'text-green-800' : 'text-red-800'}`}>
        {online ? 'ONLINE — fetch stops now' : 'OFFLINE — using saved data'}
      </p>

      {rideStage && (
        <BigButton tone="dark" onClick={() => onRide(rideStage.id)}>
          RIDE {rideStage.name.toUpperCase()}
        </BigButton>
      )}

      {race.stages.map((stage) => {
        const active = stage.variants.find((v) => v.id === stage.activeVariantId)
        const stopCount = active?.stops.length ?? 0
        const missing = stage.segments.filter(
          (seg) => active && !coversSegment(active.points, seg.points),
        )
        return (
          <BigButton key={stage.id} onClick={() => onOpenStage(stage.id)}>
            <div>{stage.name.toUpperCase()}</div>
            <div className="text-base font-semibold mt-1">
              {stage.variants.length === 0
                ? 'No GPX yet — tap to add'
                : `${stage.variants.length} variant${stage.variants.length === 1 ? '' : 's'} · ${stopCount} stops saved`}
            </div>
            {missing.length > 0 && (
              <div className="text-base font-bold text-red-800 mt-1">
                Active variant misses {missing.length} mandatory segment
                {missing.length === 1 ? '' : 's'}
              </div>
            )}
          </BigButton>
        )
      })}

      {!hasAnyTrack && (
        <BigButton tone="warn" disabled={loadingSample} onClick={onLoadSample}>
          {loadingSample ? 'LOADING SAMPLE…' : 'LOAD SAMPLE STAGE 1 (PARIS)'}
        </BigButton>
      )}

      {hasAnyTrack && (
        <BigButton onClick={onReset}>ERASE ALL LOCAL DATA</BigButton>
      )}

      <button
        type="button"
        className="self-start text-sm font-semibold underline m-0 p-0 bg-transparent border-0 cursor-pointer"
        onClick={() => setShowHowTo((v) => !v)}
        aria-expanded={showHowTo}
      >
        {showHowTo ? 'Hide how to' : 'How to'}
      </button>

      {showHowTo && (
        <ol className="text-base font-semibold pl-5 m-0 flex flex-col gap-2">
          <li>At home with signal: upload each stage GPX, or import a saved Strava route (saved on the phone for offline).</li>
          <li>Open a variant and tap FETCH STOPS. That saves fountains and shops locally.</li>
          <li>When a mandatory segment arrives, upload it on the stage page (or pull from Strava) and pick a covering variant.</li>
          <li>Install this app on your phone, then ride with no signal. Lists work offline.</li>
        </ol>
      )}
    </div>
  )
}
