import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  clearRace,
  collectedStravaRouteIds,
  deleteGpxFile,
  loadRace,
  saveGpxFile,
  saveRace,
  uid,
} from './db'
import { downsample, trackDistanceKm } from './geo'
import { readGpxFile } from './gpx'
import { fetchStopsAlongTrack } from './overpass'
import { HomeScreen } from './screens/HomeScreen'
import { RideScreen } from './screens/RideScreen'
import { StageScreen } from './screens/StageScreen'
import { VariantScreen } from './screens/VariantScreen'
import { consumeStravaReturn, type StravaImportKind } from './strava'
import type { Race, Screen, Stage, Stop, Variant } from './types'

export default function App() {
  const [race, setRace] = useState<Race | null>(null)
  const [screen, setScreen] = useState<Screen>({ name: 'home' })
  const [online, setOnline] = useState(navigator.onLine)
  const [fetching, setFetching] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  const [loadingSample, setLoadingSample] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pendingStravaKind, setPendingStravaKind] = useState<StravaImportKind | null>(null)
  const raceRef = useRef<Race | null>(null)

  useEffect(() => {
    void loadRace().then((loaded) => {
      raceRef.current = loaded
      setRace(loaded)
    })
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const stravaError = params.get('strava_error')
    const stravaOk = params.get('strava') === 'connected'
    if (stravaError) setError(stravaError)
    if (stravaOk || stravaError) {
      const ret = consumeStravaReturn()
      if (ret) {
        setScreen({ name: 'stage', stageId: ret.stageId })
        if (stravaOk) setPendingStravaKind(ret.kind)
      }
      window.history.replaceState({}, '', window.location.pathname)
    }
  }, [])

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

  const persist = useCallback(async (next: Race) => {
    raceRef.current = next
    setRace(next)
    await saveRace(next)
  }, [])

  const patchStage = useCallback(
    async (stageId: string, fn: (stage: Stage) => Stage) => {
      const current = raceRef.current
      if (!current) return
      const next: Race = {
        stages: current.stages.map((s) => (s.id === stageId ? fn(s) : s)),
      }
      await persist(next)
    },
    [persist],
  )

  async function addGpxToStage(
    stageId: string,
    files: File[],
    kind: 'variant' | 'segment',
    options?: { source?: 'upload' | 'strava'; stravaRouteId?: string },
  ) {
    setError(null)
    const source = options?.source ?? 'upload'
    try {
      const parsed = await Promise.all(
        files.map(async (f) => {
          const xml = await f.text()
          const meta = await readGpxFile(new File([xml], f.name, { type: f.type }))
          return { ...meta, xml }
        }),
      )
      const ids = parsed.map(() => uid())
      await Promise.all(
        parsed.map((p, i) =>
          saveGpxFile({
            id: ids[i]!,
            filename: p.filename,
            xml: p.xml,
            source,
            stravaRouteId: options?.stravaRouteId,
            savedAt: Date.now(),
          }),
        ),
      )
      await patchStage(stageId, (stage) => {
        if (kind === 'segment') {
          return {
            ...stage,
            segments: [
              ...stage.segments,
              ...parsed.map((p, i) => ({
                id: ids[i]!,
                name: p.name,
                filename: p.filename,
                createdAt: Date.now(),
                points: downsample(p.points, 20),
                source,
                stravaRouteId: options?.stravaRouteId,
              })),
            ],
          }
        }
        const variants: Variant[] = parsed.map((p, i) => ({
          id: ids[i]!,
          name: p.name,
          filename: p.filename,
          createdAt: Date.now(),
          points: downsample(p.points, 20),
          distanceKm: trackDistanceKm(p.points),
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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read GPX')
    }
  }

  async function fetchStops(stageId: string, variantId: string) {
    const stage = race?.stages.find((s) => s.id === stageId)
    const variant = stage?.variants.find((v) => v.id === variantId)
    if (!variant) return
    setFetching(true)
    setProgress('Contacting OpenStreetMap…')
    setError(null)
    try {
      const stops = await fetchStopsAlongTrack(variant.points, (done, total) => {
        setProgress(`Fetching ${done + 1}/${total} route chunks…`)
      })
      await patchStage(stageId, (s) => ({
        ...s,
        variants: s.variants.map((v) =>
          v.id === variantId
            ? { ...v, stops, fetchedAt: Date.now(), fetchError: null }
            : v,
        ),
      }))
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Fetch failed'
      await patchStage(stageId, (s) => ({
        ...s,
        variants: s.variants.map((v) =>
          v.id === variantId ? { ...v, fetchError: message } : v,
        ),
      }))
    } finally {
      setFetching(false)
      setProgress(null)
    }
  }

  async function loadSample() {
    setLoadingSample(true)
    setError(null)
    try {
      const files = await Promise.all(
        [
          ['stage1-via-river.gpx', 'variant'],
          ['stage1-via-north.gpx', 'variant'],
          ['stage1-mandatory.gpx', 'segment'],
        ].map(async ([name, kind]) => {
          const res = await fetch(`/sample/${name}`, { cache: 'no-store' })
          if (!res.ok) throw new Error(`Missing sample ${name}`)
          const blob = await res.blob()
          return { kind, file: new File([blob], name, { type: 'application/gpx+xml' }) }
        }),
      )
      const stopsRes = await fetch('/sample/stage1-via-river-stops.json', { cache: 'no-store' })
      if (!stopsRes.ok) throw new Error('Missing sample stops')
      const sampleStops = ((await stopsRes.json()) as Stop[]).map((s) => ({
        ...s,
        openingHours: s.openingHours ?? null,
      }))
      const stageId = 'stage-1'
      await addGpxToStage(
        stageId,
        files.filter((f) => f.kind === 'variant').map((f) => f.file),
        'variant',
      )
      await addGpxToStage(
        stageId,
        files.filter((f) => f.kind === 'segment').map((f) => f.file),
        'segment',
      )
      const river = raceRef.current?.stages
        .find((s) => s.id === stageId)
        ?.variants.find((v) => v.filename.includes('via-river'))
      if (river) {
        await patchStage(stageId, (s) => ({
          ...s,
          variants: s.variants.map((v) =>
            v.id === river.id
              ? { ...v, stops: sampleStops, fetchedAt: Date.now(), fetchError: null }
              : v,
          ),
        }))
      }
      setScreen({ name: 'stage', stageId })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sample load failed')
    } finally {
      setLoadingSample(false)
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
      : race.stages.find((s) => s.id === screen.stageId)

  const variant =
    screen.name === 'variant' && stage
      ? stage.variants.find((v) => v.id === screen.variantId)
      : screen.name === 'ride' && stage
        ? stage.variants.find((v) => v.id === stage.activeVariantId) ??
          stage.variants[0]
        : undefined

  return (
    <div className="max-w-xl mx-auto min-h-svh bg-white text-black">
      {error && (
        <div className="bg-red-200 border-b-4 border-black px-3 py-3 text-lg font-bold">
          {error}
        </div>
      )}
      {screen.name === 'home' && (
        <HomeScreen
          race={race}
          online={online}
          loadingSample={loadingSample}
          onOpenStage={(stageId) => setScreen({ name: 'stage', stageId })}
          onRide={(stageId) => setScreen({ name: 'ride', stageId })}
          onLoadSample={() => void loadSample()}
          onReset={() => {
            if (!confirm('Erase all stages, GPX files, and saved stops on this phone?')) return
            void clearRace().then((empty) => {
              setRace(empty)
              setScreen({ name: 'home' })
            })
          }}
        />
      )}
      {screen.name === 'stage' && stage && (
        <StageScreen
          stage={stage}
          importedStravaRouteIds={importedStravaRouteIds}
          initialStravaKind={pendingStravaKind}
          onStravaPanelOpened={() => setPendingStravaKind(null)}
          onBack={() => setScreen({ name: 'home' })}
          onRename={(name) => void patchStage(stage.id, (s) => ({ ...s, name }))}
          onAddVariants={(files, options) => void addGpxToStage(stage.id, files, 'variant', options)}
          onAddSegments={(files, options) => void addGpxToStage(stage.id, files, 'segment', options)}
          onOpenVariant={(variantId) =>
            setScreen({ name: 'variant', stageId: stage.id, variantId })
          }
          onActivate={(variantId) =>
            void patchStage(stage.id, (s) => ({ ...s, activeVariantId: variantId }))
          }
          onDeleteVariant={(variantId) => {
            void deleteGpxFile(variantId)
            void patchStage(stage.id, (s) => ({
              ...s,
              variants: s.variants.filter((v) => v.id !== variantId),
              activeVariantId:
                s.activeVariantId === variantId
                  ? (s.variants.find((v) => v.id !== variantId)?.id ?? null)
                  : s.activeVariantId,
            }))
          }}
          onDeleteSegment={(segmentId) => {
            void deleteGpxFile(segmentId)
            void patchStage(stage.id, (s) => ({
              ...s,
              segments: s.segments.filter((seg) => seg.id !== segmentId),
            }))
          }}
          onRide={() => setScreen({ name: 'ride', stageId: stage.id })}
        />
      )}
      {screen.name === 'variant' && stage && variant && (
        <VariantScreen
          stage={stage}
          variant={variant}
          online={online}
          fetching={fetching}
          progress={progress}
          onBack={() => setScreen({ name: 'stage', stageId: stage.id })}
          onFetch={() => void fetchStops(stage.id, variant.id)}
          onActivate={() =>
            void patchStage(stage.id, (s) => ({ ...s, activeVariantId: variant.id }))
          }
        />
      )}
      {screen.name === 'ride' && stage && variant && (
        <RideScreen
          stage={stage}
          variant={variant}
          onBack={() => setScreen({ name: 'stage', stageId: stage.id })}
          onChangeVariant={(variantId) =>
            void patchStage(stage.id, (s) => ({ ...s, activeVariantId: variantId }))
          }
        />
      )}
      {screen.name !== 'home' && !stage && (
        <p className="p-4 text-xl font-bold">Stage missing. Go back home.</p>
      )}
    </div>
  )
}
