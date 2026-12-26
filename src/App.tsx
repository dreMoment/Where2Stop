import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { deleteGpxFile, saveGpxFile, uid } from './db'
import { downsample, trackDistanceKm } from './geo'
import { parseGpx } from './gpx'
import { fetchStopsAlongTrack } from './overpass'
import { collectedStravaRouteIds } from './race'
import { GarminScreen } from './screens/GarminScreen'
import { HomeScreen } from './screens/HomeScreen'
import { RideScreen } from './screens/RideScreen'
import { StageScreen } from './screens/StageScreen'
import { VariantScreen } from './screens/VariantScreen'
import type { StravaCallbackResult, StravaImportKind } from './strava'
import type { Screen, Stage, Variant } from './types'
import { useRaceStore } from './useRaceStore'

function message(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

export default function App({
  initialStravaCallback = null,
}: {
  initialStravaCallback?: StravaCallbackResult | null
}) {
  const { race, loadError, patchStage, setStageCount } = useRaceStore()
  const [screen, setScreen] = useState<Screen>(() =>
    initialStravaCallback?.returnTo
      ? { name: 'stage', stageId: initialStravaCallback.returnTo.stageId }
      : { name: 'home' },
  )
  const [online, setOnline] = useState(navigator.onLine)
  const [fetching, setFetching] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(initialStravaCallback?.error ?? null)
  const [pendingStravaKind, setPendingStravaKind] = useState<StravaImportKind | null>(
    initialStravaCallback?.connected ? initialStravaCallback.returnTo?.kind ?? null : null,
  )
  const importQueueRef = useRef<Promise<void>>(Promise.resolve())

  // Screens live in browser history so the phone's Back gesture retraces them.
  useEffect(() => {
    window.history.replaceState({ screen, screenDepth: 0 }, '')
    const onPop = (event: PopStateEvent) => {
      const next = (event.state as { screen?: Screen } | null)?.screen
      if (next) setScreen(next)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
    // Only on first mount: later screens are pushed by goTo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const goTo = useCallback((next: Screen) => {
    const depth = (window.history.state as { screenDepth?: number } | null)?.screenDepth ?? 0
    window.history.pushState({ screen: next, screenDepth: depth + 1 }, '')
    setScreen(next)
  }, [])

  /** In-app back: use real history when the parent screen is the previous entry. */
  const goBack = useCallback((parent: Screen) => {
    const depth = (window.history.state as { screenDepth?: number } | null)?.screenDepth ?? 0
    if (depth > 0) {
      window.history.back()
    } else {
      window.history.replaceState({ screen: parent, screenDepth: 0 }, '')
      setScreen(parent)
    }
  }, [])

  // Move focus to the new screen's heading so screen readers announce it.
  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>('#root h1')?.focus({ preventScroll: true })
      window.scrollTo(0, 0)
    })
    return () => window.cancelAnimationFrame(id)
  }, [screen])

  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])

  useEffect(() => {
    if (screen.name !== 'home') return
    const html = document.documentElement
    const body = document.body
    const prevHtml = html.style.overflow
    const prevBody = body.style.overflow
    html.style.overflow = 'hidden'
    body.style.overflow = 'hidden'
    return () => {
      html.style.overflow = prevHtml
      body.style.overflow = prevBody
    }
  }, [screen.name])

  const updateStage = useCallback(
    (stageId: string, change: (stage: Stage) => Stage, fallback: string) => {
      void patchStage(stageId, change).catch((cause: unknown) => {
        setError(message(cause, fallback))
      })
    },
    [patchStage],
  )

  /** Search stops for each route and save them. Returns one message per failure. */
  async function findStops(stageId: string, variants: Variant[]): Promise<string[]> {
    const discoveryFailures: string[] = []
    for (const [index, variant] of variants.entries()) {
      const label = variant.name || variant.filename || `Route ${index + 1}`
      try {
        setProgress(
          `Finding stops for ${label} (${index + 1}/${variants.length}) — contacting OpenStreetMap…`,
        )
        const found = await fetchStopsAlongTrack(variant.points, (done, total) => {
          const chunkProgress =
            done === 0 ? `preparing ${total} chunks` : `${done}/${total} chunks fetched`
          setProgress(
            `Finding stops for ${label} (${index + 1}/${variants.length}) — ${chunkProgress}`,
          )
        })
        await patchStage(stageId, (current) => ({
          ...current,
          variants: current.variants.map((entry) =>
            entry.id === variant.id
              ? { ...entry, ...found, fetchedAt: Date.now(), fetchError: null }
              : entry,
          ),
        }))
      } catch (cause) {
        const fetchError = message(cause, 'Stop discovery failed.')
        discoveryFailures.push(`${label}: ${fetchError}`)
        try {
          await patchStage(stageId, (current) => ({
            ...current,
            variants: current.variants.map((entry) =>
              // Stops from an earlier search are still saved and usable.
              entry.id === variant.id && entry.fetchedAt == null ? { ...entry, fetchError } : entry,
            ),
          }))
        } catch (persistError) {
          discoveryFailures.push(
            `${label}: ${message(persistError, 'Could not save the stop-discovery error.')}`,
          )
        }
      }
    }
    return discoveryFailures
  }

  async function importVariants(
    stageId: string,
    files: File[],
    options?: { source?: 'upload' | 'strava'; stravaRouteId?: string },
  ) {
    if (files.length === 0) return

    setFetching(true)
    setProgress(`Reading ${files.length} GPX file${files.length === 1 ? '' : 's'}…`)
    setError(null)
    const source = options?.source ?? 'upload'
    const ids: string[] = []
    try {
      const parsed = await Promise.all(
        files.map(async (file, index) => {
          setProgress(
            `Reading ${file.name || `GPX file ${index + 1}`} (${index + 1}/${files.length})…`,
          )
          const xml = await file.text()
          return { ...parseGpx(xml), filename: file.name, xml }
        }),
      )
      ids.push(...parsed.map(() => uid()))
      setProgress(`Saving ${files.length} route${files.length === 1 ? '' : 's'} offline…`)
      const results = await Promise.allSettled(
        parsed.map((entry, index) =>
          saveGpxFile({
            id: ids[index]!,
            filename: entry.filename,
            xml: entry.xml,
            source,
            stravaRouteId: options?.stravaRouteId,
            savedAt: Date.now(),
          }),
        ),
      )
      const failed = results.find((result) => result.status === 'rejected')
      if (failed?.status === 'rejected') throw failed.reason

      const createdAt = Date.now()
      const variants: Variant[] = parsed.map((entry, index) => ({
        id: ids[index]!,
        name: entry.name,
        filename: entry.filename,
        createdAt,
        points: downsample(entry.points, 20),
        distanceKm: trackDistanceKm(entry.points),
        stops: [],
        spareWater: [],
        fetchedAt: null,
        fetchError: null,
        source,
        stravaRouteId: options?.stravaRouteId,
      }))
      await patchStage(stageId, (stage) => {
        return {
          ...stage,
          variants: [...stage.variants, ...variants],
          activeVariantId: stage.activeVariantId ?? variants[0]?.id ?? null,
        }
      })

      const discoveryFailures = await findStops(stageId, variants)
      if (discoveryFailures.length > 0) {
        setError(
          `The route${variants.length === 1 ? ' was' : 's were'} saved, but stop discovery had problems: ${discoveryFailures.join(' ')}`,
        )
      }
    } catch (cause) {
      await Promise.allSettled(ids.map((id) => deleteGpxFile(id)))
      const importError = message(cause, 'Could not import GPX.')
      setError(importError)
      throw cause instanceof Error ? cause : new Error(importError)
    } finally {
      setFetching(false)
      setProgress(null)
    }
  }

  function addVariantsToStage(
    stageId: string,
    files: File[],
    options?: { source?: 'upload' | 'strava'; stravaRouteId?: string },
  ): Promise<void> {
    const operation = importQueueRef.current.then(() => importVariants(stageId, files, options))
    importQueueRef.current = operation.catch(() => undefined)
    return operation
  }

  function searchStopsAgain(stageId: string, variant: Variant) {
    importQueueRef.current = importQueueRef.current.then(async () => {
      setFetching(true)
      setError(null)
      try {
        const failures = await findStops(stageId, [variant])
        if (failures.length > 0) setError(`Stop search failed. ${failures.join(' ')}`)
      } finally {
        setFetching(false)
        setProgress(null)
      }
    })
  }

  function deleteVariant(stageId: string, variantId: string) {
    void patchStage(stageId, (current) => ({
      ...current,
      variants: current.variants.filter((entry) => entry.id !== variantId),
      activeVariantId:
        current.activeVariantId === variantId
          ? current.variants.find((entry) => entry.id !== variantId)?.id ?? null
          : current.activeVariantId,
    }))
      .then(() => deleteGpxFile(variantId))
      .catch((cause: unknown) => {
        setError(message(cause, 'Could not delete variant.'))
      })
  }

  const importedStravaRouteIds = useMemo(
    () => (race ? collectedStravaRouteIds(race) : new Set<string>()),
    [race],
  )

  if (!race) {
    return <p className="p-4 text-2xl font-black">Loading saved race…</p>
  }

  const stage =
    screen.name === 'home' || screen.name === 'garmin'
      ? undefined
      : race.stages.find((entry) => entry.id === screen.stageId)

  const variant =
    screen.name === 'variant' && stage
      ? stage.variants.find((entry) => entry.id === screen.variantId)
      : screen.name === 'ride' && stage
        ? stage.variants.find((entry) => entry.id === stage.activeVariantId) ??
          stage.variants[0]
        : undefined

  return (
    <div
      className={`mx-auto bg-white text-black sm:border-x-4 sm:border-black ${
        screen.name === 'variant' ? 'max-w-xl lg:max-w-6xl' : 'max-w-xl'
      } ${
        screen.name === 'home' ? 'flex h-dvh flex-col overflow-hidden' : 'min-h-svh'
      }`}
    >
      {error ?? loadError ? (
        <div
          className="flex shrink-0 items-start gap-3 border-b-4 border-black bg-[#fee2e2] px-3 py-3 text-lg font-bold text-[#7f1d1d]"
          role="alert"
        >
          <span className="min-w-0 flex-1">{error ?? loadError}</span>
          {error ? (
            <button
              type="button"
              onClick={() => setError(null)}
              className="min-h-11 shrink-0 cursor-pointer border-4 border-black bg-white px-3 text-base font-black text-black"
            >
              DISMISS
            </button>
          ) : null}
        </div>
      ) : null}
      {fetching ? (
        <div
          className="shrink-0 bg-yellow-200 border-b-4 border-black px-3 py-3 text-lg font-bold"
          role="status"
          aria-live="polite"
        >
          {progress ?? 'Importing route and finding stops…'}
        </div>
      ) : null}
      {screen.name === 'home' ? (
        <div className="min-h-0 flex-1">
          <HomeScreen
            race={race}
            online={online}
            onOpenGarmin={() => goTo({ name: 'garmin' })}
            onOpenStage={(stageId) => goTo({ name: 'stage', stageId })}
            onSetStageCount={(count) => {
              setError(null)
              void setStageCount(count).catch((cause: unknown) => {
                setError(message(cause, 'Could not update the number of stages.'))
              })
            }}
          />
        </div>
      ) : null}
      {screen.name === 'garmin' ? (
        <GarminScreen race={race} online={online} onBack={() => goBack({ name: 'home' })} />
      ) : null}
      {screen.name === 'stage' && stage ? (
        <StageScreen
          stage={stage}
          importedStravaRouteIds={importedStravaRouteIds}
          initialStravaKind={pendingStravaKind}
          onStravaPanelOpened={() => setPendingStravaKind(null)}
          onBack={() => goBack({ name: 'home' })}
          onRename={(name) =>
            updateStage(stage.id, (current) => ({ ...current, name }), 'Could not rename stage.')
          }
          onAddVariants={(files, options) => addVariantsToStage(stage.id, files, options)}
          onOpenVariant={(variantId) =>
            goTo({ name: 'variant', stageId: stage.id, variantId })
          }
          onActivate={(variantId) =>
            updateStage(
              stage.id,
              (current) => ({ ...current, activeVariantId: variantId }),
              'Could not activate variant.',
            )
          }
          onRide={() => goTo({ name: 'ride', stageId: stage.id })}
        />
      ) : null}
      {screen.name === 'variant' && stage && variant ? (
        <VariantScreen
          stage={stage}
          variant={variant}
          searching={fetching}
          onSearchStops={() => searchStopsAgain(stage.id, variant)}
          onBack={() => goBack({ name: 'stage', stageId: stage.id })}
          onDelete={() => {
            goBack({ name: 'stage', stageId: stage.id })
            deleteVariant(stage.id, variant.id)
          }}
          onActivate={() =>
            updateStage(
              stage.id,
              (current) => ({ ...current, activeVariantId: variant.id }),
              'Could not activate variant.',
            )
          }
        />
      ) : null}
      {screen.name === 'ride' && stage && variant ? (
        <RideScreen
          stage={stage}
          variant={variant}
          onBack={() => goBack({ name: 'stage', stageId: stage.id })}
          onChangeVariant={(variantId) =>
            updateStage(
              stage.id,
              (current) => ({ ...current, activeVariantId: variantId }),
              'Could not change variant.',
            )
          }
        />
      ) : null}
      {screen.name !== 'home' && screen.name !== 'garmin' && !stage ? (
        <p className="p-4 text-xl font-bold">Stage missing. Go back home.</p>
      ) : null}
    </div>
  )
}
