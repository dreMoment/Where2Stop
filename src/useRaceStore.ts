import { useCallback, useEffect, useRef, useState } from 'react'
import { deleteGpxFile, loadRace, saveRace } from './db'
import { emptyRace, resizeRace } from './race'
import type { Race, Stage } from './types'

export function useRaceStore() {
  const [race, setRace] = useState<Race | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const raceRef = useRef<Race | null>(null)
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve())

  useEffect(() => {
    void loadRace()
      .then((loaded) => {
        raceRef.current = loaded
        setRace(loaded)
      })
      .catch((cause: unknown) => {
        const fallback = emptyRace()
        raceRef.current = fallback
        setRace(fallback)
        setLoadError(cause instanceof Error ? cause.message : 'Could not load saved race data.')
      })
  }, [])

  const updateRace = useCallback((change: (current: Race) => Race): Promise<void> => {
    const operation = writeQueueRef.current.then(async () => {
      const current = raceRef.current
      if (!current) throw new Error('Race data is still loading.')
      const next = change(current)
      await saveRace(next)
      raceRef.current = next
      setRace(next)
    })
    writeQueueRef.current = operation.catch(() => undefined)
    return operation
  }, [])

  const patchStage = useCallback(
    (stageId: string, change: (stage: Stage) => Stage) =>
      updateRace((current) => ({
        stages: current.stages.map((stage) =>
          stage.id === stageId ? change(stage) : stage,
        ),
      })),
    [updateRace],
  )

  const setStageCount = useCallback((count: number): Promise<void> => {
    const operation = writeQueueRef.current.then(async () => {
      const current = raceRef.current
      if (!current) throw new Error('Race data is still loading.')
      const removedGpxIds = current.stages
        .slice(count)
        .flatMap((stage) => stage.variants.map((entry) => entry.id))
      const next = resizeRace(current, count)
      if (next === current) return
      await saveRace(next)
      raceRef.current = next
      setRace(next)
      await Promise.allSettled(removedGpxIds.map(deleteGpxFile))
    })
    writeQueueRef.current = operation.catch(() => undefined)
    return operation
  }, [])

  return { race, loadError, patchStage, setStageCount }
}
