import { useState } from 'react'
import { BigButton, FileButton } from '../components/BigButton'
import { StravaImportPanel } from '../components/StravaImport'
import { formatKm } from '../geo'
import type { StravaImportKind } from '../strava'
import type { Stage } from '../types'

export function StageScreen({
  stage,
  importedStravaRouteIds,
  initialStravaKind = null,
  onStravaPanelOpened,
  onBack,
  onRename,
  onAddVariants,
  onOpenVariant,
  onActivate,
  onDeleteVariant,
  onRide,
}: {
  stage: Stage
  importedStravaRouteIds: ReadonlySet<string>
  initialStravaKind?: StravaImportKind | null
  onStravaPanelOpened?: () => void
  onBack: () => void
  onRename: (name: string) => void
  onAddVariants: (files: File[], options?: { source?: 'upload' | 'strava'; stravaRouteId?: string }) => void | Promise<void>
  onOpenVariant: (variantId: string) => void
  onActivate: (variantId: string) => void
  onDeleteVariant: (variantId: string) => void
  onRide: () => void
}) {
  const canRide = stage.variants.length > 0
  const [stravaKind, setStravaKind] = useState<StravaImportKind | null>(null)
  const openStravaKind = stravaKind ?? initialStravaKind

  function closeStravaPanel() {
    setStravaKind(null)
    onStravaPanelOpened?.()
  }

  return (
    <div className="flex flex-col gap-3 p-3 pb-10">
      <BigButton onClick={onBack}>← ALL STAGES</BigButton>
      <input
        value={stage.name}
        onChange={(e) => onRename(e.target.value)}
        className="w-full min-h-16 text-3xl font-black px-3 border-4 border-black"
        aria-label="Stage name"
      />

      {canRide && (
        <BigButton tone="dark" onClick={onRide}>
          RIDE THIS STAGE
        </BigButton>
      )}

      <h2 className="text-2xl font-black m-0 mt-2">Variants</h2>
      <FileButton accept=".gpx,application/gpx+xml" multiple tone="dark" onFiles={onAddVariants}>
        + ADD VARIANT GPX
      </FileButton>
      <BigButton tone="warn" onClick={() => setStravaKind('variant')}>
        + FROM STRAVA
      </BigButton>

      {openStravaKind && (
        <StravaImportPanel
          stageId={stage.id}
          kind={openStravaKind}
          importedRouteIds={importedStravaRouteIds}
          onClose={closeStravaPanel}
          onImported={async (file, meta) => {
            const opts = { source: 'strava' as const, stravaRouteId: meta.stravaRouteId }
            await onAddVariants([file], opts)
          }}
        />
      )}

      {stage.variants.length === 0 && (
        <p className="text-lg font-semibold">No variants. Upload a GPX for this stage.</p>
      )}

      {stage.variants.map((v) => {
        const active = stage.activeVariantId === v.id
        const water = v.stops.filter((s) => s.type === 'water').length
        const grocery = v.stops.filter((s) => s.type === 'grocery').length
        return (
          <div key={v.id} className={`border-4 p-3 flex flex-col gap-2 ${active ? 'border-black bg-yellow-100' : 'border-black'}`}>
            <div className="text-2xl font-black leading-tight">{v.name}</div>
            <div className="text-base font-semibold">
              {formatKm(v.distanceKm)} · {water} water · {grocery} grocery
              {v.source === 'strava' ? ' · Strava' : ''}
              {active ? ' · ACTIVE' : ''}
            </div>
            <BigButton onClick={() => onOpenVariant(v.id)}>OPEN VARIANT</BigButton>
            {!active && (
              <BigButton tone="warn" onClick={() => onActivate(v.id)}>
                SET ACTIVE
              </BigButton>
            )}
            <BigButton onClick={() => onDeleteVariant(v.id)}>DELETE VARIANT</BigButton>
          </div>
        )
      })}
    </div>
  )
}
