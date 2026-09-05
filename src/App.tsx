import { useCallback, useEffect, useMemo, useState } from 'react'
import { deleteGpxFile, saveGpxFile, uid } from './db'
import { downsample, trackDistanceKm } from './geo'
import { parseGpx } from './gpx'
import { fetchStopsAlongTrack } from './overpass'
import { collectedStravaRouteIds } from './race'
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
  const { race, loadError, patchStage, resetRace } = useRaceStore()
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

  async function addGpxToStage(
    stageId: string,
    files: File[],
    kind: 'variant' | 'segment',
    options?: { source?: 'upload' | 'strava'; stravaRouteId?: string },
  ) {
    setError(null)
    const source = options?.source ?? 'upload'
    const ids: string[] = []
    try {
      const parsed = await Promise.all(
        files.map(async (file) => {
          const xml = await file.text()
          return { ...parseGpx(xml), filename: file.name, xml }
        }),
      )
      ids.push(...parsed.map(() => uid()))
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
      await patchStage(stageId, (stage) => {
        if (kind === 'segment') {
          return {
            ...stage,
            segments: [
              ...stage.segments,
              ...parsed.map((entry, index) => ({
                id: ids[index]!,
                name: entry.name,
                filename: entry.filename,
                createdAt,
                points: downsample(entry.points, 20),
                source,
                stravaRouteId: options?.stravaRouteId,
              })),
            ],
          }
        }
        const variants: Variant[] = parsed.map((entry, index) => ({
          id: ids[index]!,
          name: entry.name,
          filename: entry.filename,
          createdAt,
          points: downsample(entry.points, 20),
          distanceKm: trackDistanceKm(entry.points),
          stops: [],
          fetchedAt: null,
          fetchError: null,
          source,
          stravaRouteId: options?.stravaRouteId,
        }))
        return {
          ...stage,
          variants: [...stage.variants, ...variants],
          activeVariantId: stage.activeVariantId ?? variants[0]?.id ?? null,
        }
      })
    } catch (cause) {
      await Promise.allSettled(ids.map(deleteGpxFile))
      const error = cause instanceof Error ? cause : new Error('Could not read GPX.')
      setError(error.message)
      throw error
    }
  }

  async function fetchStops(stageId: string, variantId: string) {
    const stage = race?.stages.find((entry) => entry.id === stageId)
    const variant = stage?.variants.find((entry) => entry.id === variantId)
    if (!variant) return
    setFetching(true)
    setProgress('Contacting OpenStreetMap…')
    setError(null)
    try {
      const stops = await fetchStopsAlongTrack(variant.points, (done, total) => {
        setProgress(
          done === 0
            ? `Preparing ${total} route chunks…`
            : `Fetched ${done}/${total} route chunks…`,
        )
      })
      await patchStage(stageId, (current) => ({
        ...current,
        variants: current.variants.map((entry) =>
          entry.id === variantId
            ? { ...entry, stops, fetchedAt: Date.now(), fetchError: null }
            : entry,
        ),
      }))
    } catch (cause) {
      const fetchError = message(cause, 'Fetch failed')
      try {
        await patchStage(stageId, (current) => ({
          ...current,
          variants: current.variants.map((entry) =>
            entry.id === variantId ? { ...entry, fetchError } : entry,
          ),
        }))
      } catch (persistError) {
        setError(message(persistError, fetchError))
      }
    } finally {
      setFetching(false)
      setProgress(null)
    }
  }

  const importedStravaRouteIds = useMemo(
    () => (race ? collectedStravaRouteIds(race) : new Set<string>()),
    [race],
  )

  if (!race) {
    return <p className="p-4 text-2xl font-black">Loading saved race…</p>
  }

  const stage =
    screen.name === 'home'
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
      className={`max-w-xl mx-auto bg-white text-black ${
        screen.name === 'home' ? 'flex h-dvh flex-col overflow-hidden' : 'min-h-svh'
      }`}
    >
      {error ?? loadError ? (
        <div className="shrink-0 bg-red-200 border-b-4 border-black px-3 py-3 text-lg font-bold">
          {error ?? loadError}
        </div>
      ) : null}
      {screen.name === 'home' ? (
        <div className="min-h-0 flex-1">
          <HomeScreen
            race={race}
            online={online}
            onOpenStage={(stageId) => setScreen({ name: 'stage', stageId })}
            onReset={() => {
              if (!confirm('Erase all stages, GPX files, and saved stops on this phone?')) return
              void resetRace()
                .then(() => setScreen({ name: 'home' }))
                .catch((cause: unknown) => {
                  setError(message(cause, 'Could not erase local data.'))
                })
            }}
          />
        </div>
      ) : null}
      {screen.name === 'stage' && stage ? (
        <StageScreen
          stage={stage}
          importedStravaRouteIds={importedStravaRouteIds}
          initialStravaKind={pendingStravaKind}
          onStravaPanelOpened={() => setPendingStravaKind(null)}
          onBack={() => setScreen({ name: 'home' })}
          onRename={(name) =>
            updateStage(stage.id, (current) => ({ ...current, name }), 'Could not rename stage.')
          }
          onAddVariants={(files, options) => addGpxToStage(stage.id, files, 'variant', options)}
          onAddSegments={(files, options) => addGpxToStage(stage.id, files, 'segment', options)}
          onOpenVariant={(variantId) =>
            setScreen({ name: 'variant', stageId: stage.id, variantId })
          }
          onActivate={(variantId) =>
            updateStage(
              stage.id,
              (current) => ({ ...current, activeVariantId: variantId }),
              'Could not activate variant.',
            )
          }
          onDeleteVariant={(variantId) => {
            void patchStage(stage.id, (current) => ({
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
          }}
          onDeleteSegment={(segmentId) => {
            void patchStage(stage.id, (current) => ({
              ...current,
              segments: current.segments.filter((entry) => entry.id !== segmentId),
            }))
              .then(() => deleteGpxFile(segmentId))
              .catch((cause: unknown) => {
                setError(message(cause, 'Could not delete segment.'))
              })
          }}
          onRide={() => setScreen({ name: 'ride', stageId: stage.id })}
        />
      ) : null}
      {screen.name === 'variant' && stage && variant ? (
        <VariantScreen
          stage={stage}
          variant={variant}
          online={online}
          fetching={fetching}
          progress={progress}
          onBack={() => setScreen({ name: 'stage', stageId: stage.id })}
          onFetch={() => void fetchStops(stage.id, variant.id)}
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
          onBack={() => setScreen({ name: 'stage', stageId: stage.id })}
          onChangeVariant={(variantId) =>
            updateStage(
              stage.id,
              (current) => ({ ...current, activeVariantId: variantId }),
              'Could not change variant.',
            )
          }
        />
      ) : null}
      {screen.name !== 'home' && !stage ? (
        <p className="p-4 text-xl font-bold">Stage missing. Go back home.</p>
      ) : null}
    </div>
  )
}
