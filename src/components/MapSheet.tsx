import { useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { MapView } from './MapView'
import { useFocusTrap } from '../hooks/useFocusTrap'
import type { Stop, TrackPoint } from '../types'

/** Full-screen route map for ride mode: the stop cards stay where they were underneath. */
export function MapSheet({
  title,
  points,
  stops,
  user,
  focusUser,
  focusPoints,
  fromKm,
  now,
  next = [],
  onStopClick,
  onClose,
}: {
  title: string
  points: TrackPoint[]
  stops: Stop[]
  user: { lat: number; lon: number } | null
  focusUser: boolean
  focusPoints?: Array<{ lat: number; lon: number }>
  fromKm?: number
  now?: Date
  /** Next stops to summarise under the map, with their distance text. */
  next?: Array<{ stop: Stop; distance: string }>
  onStopClick: (stop: Stop) => void
  onClose: () => void
}) {
  const sheetRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  useFocusTrap(sheetRef)
  const chips = Object.fromEntries(next.map((entry) => [entry.stop.osmId, entry.distance]))

  useLayoutEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useLayoutEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    sheetRef.current?.focus({ preventScroll: true })
    const root = document.getElementById('root')
    const body = document.body
    const prevOverflow = body.style.overflow
    if (root) root.inert = true
    body.style.overflow = 'hidden'
    return () => {
      if (root) root.inert = false
      body.style.overflow = prevOverflow
      previous?.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // The stop map sits on top of this sheet and handles its own Escape.
      if (event.key === 'Escape' && !document.querySelector('[data-stop-map]')) onCloseRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return createPortal(
    <div
      ref={sheetRef}
      className="fixed inset-0 z-[1900] flex flex-col bg-white outline-none"
      data-map-sheet
      role="dialog"
      aria-modal="true"
      aria-labelledby="map-sheet-title"
      tabIndex={-1}
    >
      <div className="safe-x safe-top flex items-center justify-between gap-3 pb-2">
        <h2 id="map-sheet-title" className="m-0 min-w-0 truncate text-2xl font-black">
          {title}
        </h2>
        <button
          type="button"
          onClick={() => onCloseRef.current()}
          className="min-h-14 shrink-0 cursor-pointer border-4 border-black bg-black px-4 text-lg font-black text-white active:translate-y-px"
        >
          CLOSE
        </button>
      </div>
      <div className="min-h-0 flex-1">
        <MapView
          fill
          points={points}
          stops={stops}
          user={user}
          focusUser={focusUser}
          focusPoints={focusPoints}
          fromKm={fromKm}
          chips={chips}
          now={now}
          onStopClick={onStopClick}
        />
      </div>
      {next.length > 0 && (
        <div className="safe-x safe-bottom grid grid-cols-1 gap-2 border-t-4 border-black pt-2">
          {next.map(({ stop, distance }) => (
            <button
              key={stop.osmId}
              type="button"
              onClick={() => onStopClick(stop)}
              className={`flex min-h-12 w-full cursor-pointer items-center gap-3 border-4 border-black px-3 text-left ${
                stop.type === 'water' ? 'bg-[#dbeafe]' : 'bg-[#dcfce7]'
              }`}
            >
              <span className="shrink-0 text-xs font-black uppercase">
                Next {stop.type}
              </span>
              <span className="shrink-0 text-lg font-black tabular-nums">{distance}</span>
              <span className="min-w-0 flex-1 truncate text-base font-bold">{stop.name}</span>
              <span aria-hidden className="text-xl font-black">
                →
              </span>
            </button>
          ))}
        </div>
      )}
    </div>,
    document.body,
  )
}
