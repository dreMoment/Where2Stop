import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { MapView } from './MapView'
import { useFocusTrap } from '../hooks/useFocusTrap'
import { useBackToClose } from '../hooks/useBackToClose'
import { isDoubtful } from '../food'
import { stopGlyph } from '../stopText'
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
  status,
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
  /** Live ride status (GPS, off route, alerts) kept visible over the map. */
  status?: ReactNode
  onStopClick: (stop: Stop) => void
  onClose: () => void
}) {
  const sheetRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  const closeRef = useRef<() => void>(() => onCloseRef.current())
  useFocusTrap(sheetRef)
  const close = useBackToClose(onClose)
  useLayoutEffect(() => {
    closeRef.current = close
  }, [close])
  const [showKey, setShowKey] = useState(false)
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
      if (event.key === 'Escape' && !document.querySelector('[data-stop-map]')) closeRef.current()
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
          onClick={() => setShowKey((v) => !v)}
          aria-expanded={showKey}
          className="ml-auto min-h-12 shrink-0 cursor-pointer border-4 border-black bg-white px-3 text-base font-black active:translate-y-px"
        >
          KEY
        </button>
        <button
          type="button"
          onClick={close}
          className="min-h-14 shrink-0 cursor-pointer border-4 border-black bg-black px-4 text-lg font-black text-white active:translate-y-px"
        >
          CLOSE
        </button>
      </div>
      {status}
      <div className="min-h-0 flex-1">
        <MapView
          fill
          showLegend={showKey}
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
              <span
                aria-hidden
                className={`stop-pin shrink-0 stop-pin--${stop.type} ${isDoubtful(stop) ? 'stop-pin--doubtful' : ''}`}
              >
                {stopGlyph(stop)}
              </span>
              <span className="sr-only">Next {stop.type}: </span>
              <span className="w-20 shrink-0 text-lg font-black tabular-nums">{distance}</span>
              <span className="line-clamp-2 min-w-0 flex-1 text-base font-bold leading-tight">
                {stop.name}
              </span>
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
