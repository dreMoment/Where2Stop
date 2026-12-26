import { useEffect, useRef, useState } from 'react'
import { BigButton, Facts } from '../components/BigButton'
import { formatKm } from '../geo'
import { MAX_STAGE_COUNT, MIN_STAGE_COUNT } from '../race'
import type { Race } from '../types'

export function HomeScreen({
  race,
  online,
  onOpenGarmin,
  onOpenStage,
  onSetStageCount,
}: {
  race: Race
  online: boolean
  onOpenGarmin: () => void
  onOpenStage: (stageId: string) => void
  onSetStageCount: (count: number) => void
}) {
  const [showHowTo, setShowHowTo] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [stageCount, setStageCount] = useState(String(race.stages.length))
  const dialogRef = useRef<HTMLDialogElement>(null)
  const currentStageCount = race.stages.length
  const pendingCount = Number(stageCount)
  const removing =
    Number.isFinite(pendingCount) && pendingCount >= MIN_STAGE_COUNT
      ? Math.max(0, currentStageCount - Math.trunc(pendingCount))
      : 0

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (showSettings && !dialog.open) {
      dialog.showModal()
      // Start on the value, not on "−", so a stray Enter can't lower the count.
      dialog.querySelector<HTMLInputElement>('#stage-count')?.focus()
    }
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
      <div className="flex shrink-0 items-center justify-between gap-3">
        <h1 tabIndex={-1} className="m-0 min-w-0 text-[2rem] font-black leading-none tracking-tight outline-none">
          Where2Stop
        </h1>
        <button
          type="button"
          className="min-h-12 shrink-0 cursor-pointer border-4 border-black bg-white px-3 text-base font-black active:translate-y-px"
          onClick={openSettings}
          aria-haspopup="dialog"
        >
          SETTINGS
        </button>
      </div>
      <div className="flex shrink-0 items-center justify-between gap-3">
        <p
          className={`m-0 inline-flex items-center gap-2 border-2 px-2 py-1 text-sm font-black ${
            online ? 'border-[#166534] bg-[#dcfce7] text-[#14532d]' : 'border-[#991b1b] bg-[#fee2e2] text-[#7f1d1d]'
          }`}
          role="status"
        >
          <span
            aria-hidden
            className={`inline-block h-2.5 w-2.5 rounded-full ${online ? 'bg-[#16a34a]' : 'bg-[#dc2626]'}`}
          />
          {online ? 'ONLINE' : 'OFFLINE · saved data'}
        </p>
        <button
          type="button"
          className="min-h-11 shrink-0 cursor-pointer border-0 bg-transparent px-1 text-base font-black underline underline-offset-4"
          onClick={() => setShowHowTo((v) => !v)}
          aria-expanded={showHowTo}
        >
          {showHowTo ? 'BACK TO STAGES' : 'HOW IT WORKS'}
        </button>
      </div>

      {showHowTo ? (
        <ol className="m-0 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto border-4 border-black p-4 pl-9 text-lg font-semibold leading-snug">
          <li>
            At home with signal: upload each stage GPX, or import a saved Strava route. It is saved
            on this phone for offline use.
          </li>
          <li>Water fountains and shops along the route are found and saved automatically.</li>
          <li>Pick the variant you will ride and set it active.</li>
          <li>Install the app on your phone. During the race, open RIDE: it works with no signal.</li>
        </ol>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
          {race.stages.map((stage) => {
            const active = stage.variants.find((v) => v.id === stage.activeVariantId)
            const water = active?.stops.filter((s) => s.type === 'water').length ?? 0
            const grocery = active?.stops.filter((s) => s.type === 'grocery').length ?? 0
            const empty = stage.variants.length === 0
            return (
              <BigButton
                key={stage.id}
                className={`shrink-0 ${empty ? 'border-dashed' : ''}`}
                onClick={() => onOpenStage(stage.id)}
              >
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-2xl font-black">{stage.name}</div>
                    {empty ? (
                      <div className="mt-1 text-base font-semibold text-neutral-700">
                        No route yet · tap to add a GPX
                      </div>
                    ) : (
                      <>
                        <div className="mt-1 line-clamp-2 text-base font-bold">
                          {active ? active.name : 'No active route'}
                        </div>
                        <div className="mt-0.5 text-base font-semibold text-neutral-700">
                          <Facts
                            items={[
                              active && formatKm(active.distanceKm),
                              `${water} water`,
                              `${grocery} grocery`,
                              stage.variants.length > 1 && `${stage.variants.length} variants`,
                            ]}
                          />
                        </div>
                        <div
                          className={`mt-1 text-sm font-black uppercase tracking-wide ${
                            active?.fetchedAt && !active.fetchError ? 'text-[#14532d]' : 'text-[#991b1b]'
                          }`}
                        >
                          {active?.fetchedAt && !active.fetchError
                            ? '✓ Saved offline'
                            : '! Stops not saved — open while online'}
                        </div>
                      </>
                    )}
                  </div>
                  <span aria-hidden className="shrink-0 text-3xl leading-none">
                    →
                  </span>
                </div>
              </BigButton>
            )
          })}
        </div>
      )}

      <dialog
        ref={dialogRef}
        className="m-auto w-[min(28rem,calc(100%-2rem))] border-4 border-black bg-white p-0 text-black backdrop:bg-black/70"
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
          <div className="flex flex-col gap-2">
            <label htmlFor="stage-count" className="text-lg font-black">
              Number of stages
            </label>
            <div className="flex items-stretch gap-2">
              <button
                type="button"
                aria-label="One stage fewer"
                disabled={Number(stageCount) <= MIN_STAGE_COUNT}
                onClick={() => setStageCount((v) => String(Math.max(MIN_STAGE_COUNT, (Number(v) || 0) - 1)))}
                className="min-h-14 w-16 shrink-0 cursor-pointer border-4 border-black bg-white text-3xl font-black disabled:cursor-not-allowed disabled:opacity-40"
              >
                −
              </button>
              <input
                id="stage-count"
                type="number"
                inputMode="numeric"
                min={MIN_STAGE_COUNT}
                max={MAX_STAGE_COUNT}
                step="1"
                required
                value={stageCount}
                onChange={(event) => setStageCount(event.target.value)}
                className="min-h-14 w-full min-w-0 appearance-none border-4 border-black px-3 text-center text-3xl font-black tabular-nums focus-visible:outline-offset-0 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
              <button
                type="button"
                aria-label="One stage more"
                disabled={Number(stageCount) >= MAX_STAGE_COUNT}
                onClick={() => setStageCount((v) => String(Math.min(MAX_STAGE_COUNT, (Number(v) || 0) + 1)))}
                className="min-h-14 w-16 shrink-0 cursor-pointer border-4 border-black bg-white text-3xl font-black disabled:cursor-not-allowed disabled:opacity-40"
              >
                +
              </button>
            </div>
          </div>
          {removing > 0 ? (
            <p
              className="m-0 border-4 border-[#991b1b] bg-[#fee2e2] p-2 text-base font-bold text-[#7f1d1d]"
              role="alert"
            >
              This deletes {removing === 1 ? 'the last stage' : `the last ${removing} stages`} and
              their saved routes from this phone.
            </p>
          ) : (
            <p className="m-0 text-base font-semibold text-neutral-700">
              Choose {MIN_STAGE_COUNT}–{MAX_STAGE_COUNT} stages.
            </p>
          )}
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <BigButton
              align="center"
              className={`sm:w-auto sm:flex-1 ${removing > 0 ? '!bg-[#991b1b] !border-[#991b1b] !text-white' : ''}`}
              tone="dark"
              type="submit"
            >
              {removing > 0 ? `APPLY · DELETE ${removing} STAGE${removing === 1 ? '' : 'S'}` : 'APPLY'}
            </BigButton>
            <BigButton
              align="center"
              className="sm:w-auto sm:flex-1"
              onClick={() => setShowSettings(false)}
            >
              CANCEL
            </BigButton>
          </div>
          <div className="border-t-4 border-black pt-4">
            <BigButton
              size="md"
              onClick={() => {
                setShowSettings(false)
                onOpenGarmin()
              }}
            >
              <span className="flex items-center justify-between gap-3">
                <span>SEND ROUTES TO GARMIN</span>
                <span aria-hidden>→</span>
              </span>
            </BigButton>
          </div>
        </form>
      </dialog>
    </div>
  )
}
