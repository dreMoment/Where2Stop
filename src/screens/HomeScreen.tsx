import { useEffect, useRef, useState } from 'react'
import { BigButton } from '../components/BigButton'
import { MAX_STAGE_COUNT, MIN_STAGE_COUNT } from '../race'
import type { Race } from '../types'

export function HomeScreen({
  race,
  online,
  onOpenStage,
  onSetStageCount,
}: {
  race: Race
  online: boolean
  onOpenStage: (stageId: string) => void
  onSetStageCount: (count: number) => void
}) {
  const [showHowTo, setShowHowTo] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [stageCount, setStageCount] = useState(String(race.stages.length))
  const dialogRef = useRef<HTMLDialogElement>(null)
  const currentStageCount = race.stages.length

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (showSettings && !dialog.open) dialog.showModal()
    if (!showSettings && dialog.open) dialog.close()
  }, [showSettings])

  function openSettings() {
    setStageCount(String(currentStageCount))
    setShowSettings(true)
  }

  function applyStageCount() {
    const parsed = Number(stageCount)
    const nextCount = Number.isFinite(parsed)
      ? Math.min(MAX_STAGE_COUNT, Math.max(MIN_STAGE_COUNT, Math.trunc(parsed)))
      : currentStageCount

    if (
      nextCount < currentStageCount &&
      !window.confirm(
        `Reduce the race to ${nextCount} stage${nextCount === 1 ? '' : 's'}? Removed stages and their saved routes will be deleted.`,
      )
    ) {
      return
    }

    onSetStageCount(nextCount)
    setShowSettings(false)
  }

  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden p-3">
      <div className="flex shrink-0 items-start justify-between gap-3">
        <h1 className="text-4xl font-black leading-none m-0">Where2Stop</h1>
        <button
          type="button"
          className="shrink-0 border-2 border-black bg-white px-3 py-2 text-sm font-black"
          onClick={openSettings}
          aria-haspopup="dialog"
        >
          SETTINGS
        </button>
      </div>
      <p
        className={`shrink-0 text-xl font-black m-0 ${online ? 'text-green-800' : 'text-red-800'}`}
      >
        {online ? 'ONLINE — ready to add routes' : 'OFFLINE — using saved data'}
      </p>

      {showHowTo ? (
        <ol className="min-h-0 flex-1 overflow-hidden text-base font-semibold pl-5 m-0 flex flex-col gap-2">
          <li>
            At home with signal: upload each stage GPX, or import a saved Strava route (saved on the
            phone for offline).
          </li>
          <li>Fountains and shops are fetched and saved automatically when you add a GPX.</li>
          <li>Pick the variant you want to ride and set it active.</li>
          <li>Install this app on your phone, then ride with no signal. Saved lists work offline.</li>
        </ol>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
          {race.stages.map((stage) => {
            const active = stage.variants.find((v) => v.id === stage.activeVariantId)
            const stopCount = active?.stops.length ?? 0
            return (
              <BigButton
                key={stage.id}
                className="shrink-0"
                onClick={() => onOpenStage(stage.id)}
              >
                <div>{stage.name.toUpperCase()}</div>
                <div className="text-base font-semibold mt-1">
                  {stage.variants.length === 0
                    ? 'No GPX yet — tap to add'
                    : `${stage.variants.length} variant${stage.variants.length === 1 ? '' : 's'} · ${stopCount} stops saved`}
                </div>
              </BigButton>
            )
          })}
        </div>
      )}

      <button
        type="button"
        className="self-start shrink-0 text-sm font-semibold underline m-0 p-0 bg-transparent border-0 cursor-pointer"
        onClick={() => setShowHowTo((v) => !v)}
        aria-expanded={showHowTo}
      >
        {showHowTo ? 'Hide how to' : 'How to'}
      </button>

      <dialog
        ref={dialogRef}
        className="m-auto w-[min(28rem,calc(100%-2rem))] border-4 border-black bg-white p-0 text-black backdrop:bg-black/60"
        aria-labelledby="settings-title"
        onCancel={() => setShowSettings(false)}
        onClose={() => setShowSettings(false)}
      >
        <form
          className="flex flex-col gap-4 p-4"
          onSubmit={(event) => {
            event.preventDefault()
            applyStageCount()
          }}
        >
          <h2 id="settings-title" className="m-0 text-3xl font-black">
            Settings
          </h2>
          <label className="flex flex-col gap-2 text-lg font-bold">
            Number of stages
            <input
              type="number"
              min={MIN_STAGE_COUNT}
              max={MAX_STAGE_COUNT}
              step="1"
              required
              value={stageCount}
              onChange={(event) => setStageCount(event.target.value)}
              className="min-h-14 border-4 border-black px-3 text-2xl font-bold"
            />
          </label>
          <p className="m-0 text-sm font-semibold">
            Choose {MIN_STAGE_COUNT}–{MAX_STAGE_COUNT} stages. Reducing the count deletes removed
            stages and their saved routes.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <BigButton className="sm:w-auto sm:flex-1" tone="dark" type="submit">
              APPLY
            </BigButton>
            <BigButton
              className="sm:w-auto sm:flex-1"
              onClick={() => setShowSettings(false)}
            >
              CANCEL
            </BigButton>
          </div>
        </form>
      </dialog>
    </div>
  )
}
