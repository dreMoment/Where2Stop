import { useState } from 'react'
import { BigButton, Facts, FileButton, TopBar } from '../components/BigButton'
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
  onRide: () => void
}) {
  const canRide = stage.variants.length > 0
  const [stravaKind, setStravaKind] = useState<StravaImportKind | null>(null)
  const openStravaKind = stravaKind ?? initialStravaKind

  function closeStravaPanel() {
    setStravaKind(null)
    onStravaPanelOpened?.()
  }

  const [renaming, setRenaming] = useState(false)

  return (
    <div className="flex flex-col gap-3 p-3 pb-10">
      <TopBar backLabel="ALL STAGES" onBack={onBack} />
      {renaming ? (
        <form
          className="flex items-stretch gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            setRenaming(false)
          }}
        >
          <input
            value={stage.name}
            onChange={(e) => onRename(e.target.value)}
            autoFocus
            aria-label="Stage name"
            className="min-h-14 min-w-0 flex-1 border-4 border-black bg-white px-3 text-2xl font-black"
          />
          <button
            type="submit"
            className="min-h-14 shrink-0 cursor-pointer border-4 border-black bg-black px-3 text-base font-black text-white"
          >
            DONE
          </button>
        </form>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <h1 tabIndex={-1} className="m-0 min-w-0 text-3xl font-black leading-tight outline-none">
            {stage.name}
          </h1>
          <button
            type="button"
            onClick={() => setRenaming(true)}
            className="min-h-12 shrink-0 cursor-pointer border-4 border-black bg-white px-3 text-base font-black active:translate-y-px"
          >
            RENAME
          </button>
        </div>
      )}

      {canRide && (
        <BigButton tone="dark" size="xl" onClick={onRide}>
          <span className="flex items-center justify-between gap-3">
            <span>RIDE THIS STAGE</span>
            <span aria-hidden>→</span>
          </span>
        </BigButton>
      )}

      <h2 className="m-0 mt-3 text-2xl font-black">
        Route variants{stage.variants.length > 0 ? ` (${stage.variants.length})` : ''}
      </h2>

      {stage.variants.length === 0 && (
        <p className="m-0 border-4 border-dashed border-black p-3 text-lg font-semibold">
          No route yet. Add the GPX for this stage below — water and shops are found
          automatically and saved on this phone.
        </p>
      )}

      {stage.variants.map((v) => {
        const active = stage.activeVariantId === v.id
        const water = v.stops.filter((s) => s.type === 'water').length
        const grocery = v.stops.filter((s) => s.type === 'grocery').length
        return (
          <div
            key={v.id}
            className={`flex flex-col border-4 border-black ${active ? 'bg-[#fef9c3]' : 'bg-white'}`}
          >
            <button
              type="button"
              onClick={() => onOpenVariant(v.id)}
              className="flex w-full cursor-pointer items-center gap-3 border-0 bg-transparent p-3 text-left active:bg-black/5"
            >
              <span className="min-w-0 flex-1">
                {active && (
                  <span className="mb-1 inline-block bg-black px-2 py-0.5 text-sm font-black text-white">
                    ACTIVE · USED IN RIDE MODE
                  </span>
                )}
                <span className="block text-2xl font-black leading-tight">{v.name}</span>
                <span className="mt-1 block text-base font-semibold text-neutral-800">
                  <Facts
                    items={[
                      formatKm(v.distanceKm),
                      `${water} water`,
                      `${grocery} grocery`,
                      v.source === 'strava' && 'from Strava',
                    ]}
                  />
                </span>
                {v.fetchError && (
                  <span className="mt-1 block text-base font-bold text-[#991b1b]">
                    Stop search failed — open to see details
                  </span>
                )}
              </span>
              <span aria-hidden className="shrink-0 text-3xl leading-none">
                →
              </span>
            </button>
            {!active && (
              <div className="border-t-2 border-black/30 px-3 py-2">
                <BigButton size="sm" onClick={() => onActivate(v.id)}>
                  SET ACTIVE
                </BigButton>
              </div>
            )}
          </div>
        )
      })}

      <div className="mt-2 flex flex-col gap-2">
        <FileButton accept=".gpx,application/gpx+xml" multiple onFiles={onAddVariants}>
          + ADD GPX FILE
        </FileButton>
        {!openStravaKind && (
          <BigButton onClick={() => setStravaKind('variant')}>
            <span className="flex items-center gap-3">
              <span aria-hidden className="h-7 w-3 shrink-0 bg-[#fc4c02]" />
              + IMPORT FROM STRAVA
            </span>
          </BigButton>
        )}
      </div>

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
    </div>
  )
}
