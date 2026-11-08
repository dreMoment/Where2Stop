import type { Stop, StopType, TrackPoint } from '../types'
import { directionToStopDeg, formatKm, type LocatedPoint } from '../geo'
import { openingState } from '../hours'
import { formatReach, isBehind, reachKm, visibleStops } from '../reach'

/** Show the live direction arrow only for stops this close (km of riding). */
const NEAR_ARROW_KM = 1.5

export function StopList({
  stops,
  filter,
  fromKm,
  section = 'all',
  now,
  track,
  user,
  emptyText,
  onStopClick,
}: {
  stops: Stop[]
  filter: 'all' | StopType
  fromKm?: number
  /** Ride mode: only stops ahead, or only recently passed ones. */
  section?: 'all' | 'ahead' | 'behind'
  now?: Date
  track?: LocatedPoint[]
  user?: TrackPoint | null
  emptyText?: string
  onStopClick?: (stop: Stop) => void
}) {
  const all = visibleStops(stops, filter, fromKm)
  const list =
    fromKm == null || section === 'all'
      ? all
      : all.filter((stop) => isBehind(stop, fromKm) === (section === 'behind'))
  const clock = now ?? new Date()

  if (list.length === 0) {
    if (emptyText === '') return null
    return (
      <p className="m-0 border-4 border-dashed border-black p-3 text-lg font-semibold">
        {emptyText ??
          (fromKm != null ? 'No more stops ahead on this variant.' : 'No stops saved yet.')}
      </p>
    )
  }

  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {list.map((stop) => (
        <li key={stop.osmId}>
          <StopCard
            stop={stop}
            fromKm={fromKm}
            now={clock}
            track={track}
            user={user}
            onClick={onStopClick}
          />
        </li>
      ))}
    </ul>
  )
}

/** Short distance label: metres below 1 km. */
function formatShort(km: number): string {
  if (km < 1) return `${Math.max(10, Math.round((km * 1000) / 10) * 10)} m`
  return formatKm(km)
}

/** Which way the stop lies relative to travel along the route. */
function sideLabel(deg: number | null): string | null {
  if (deg == null) return null
  if (deg <= 30 || deg >= 330) return 'AHEAD'
  if (deg >= 150 && deg <= 210) return 'BEHIND'
  return deg < 180 ? 'RIGHT' : 'LEFT'
}

export function StopTypeTag({ type }: { type: StopType }) {
  return (
    <span
      className={`inline-block px-2 py-0.5 text-sm font-black tracking-wide text-white ${
        type === 'water' ? 'bg-[#1d4ed8]' : 'bg-[#15803d]'
      }`}
    >
      {type === 'water' ? 'WATER' : 'GROCERY'}
    </span>
  )
}

export function StopCard({
  stop,
  fromKm,
  now,
  huge = false,
  track,
  user,
  onClick,
}: {
  stop: Stop
  fromKm?: number
  now?: Date
  huge?: boolean
  track?: LocatedPoint[]
  user?: TrackPoint | null
  onClick?: (stop: Stop) => void
}) {
  const hours = stop.type === 'grocery' ? openingState(stop.openingHours, now) : null
  const closed = hours?.status === 'closed'
  const reach = fromKm != null ? formatReach(stop, fromKm, { track, user }) : null
  // Which side of the road the stop is on, from the route heading at the stop itself.
  const roadSide = sideLabel(directionToStopDeg(stop, { track }))
  const sideText = roadSide === 'LEFT' || roadSide === 'RIGHT' ? `${roadSide.toLowerCase()} side` : null
  // A live bearing only means something with GPS and when the stop is close.
  const arrowDeg =
    reach && user && fromKm != null && reachKm(stop, fromKm) <= NEAR_ARROW_KM ? reach.arrowDeg : null
  const side = sideLabel(arrowDeg)
  const detourKm = stop.distFromRouteM / 1000
  const palette = closed
    ? 'bg-neutral-200 border-black'
    : stop.type === 'water'
      ? 'bg-[#dbeafe] border-black'
      : 'bg-[#dcfce7] border-black'

  const detourText = `+${formatShort(detourKm)} detour${sideText ? `, ${sideText}` : ''}`
  const routeLine = reach
    ? `${formatShort(Math.abs(stop.alongKm - (fromKm ?? 0)))} ${reach.back ? 'back' : ''} on route · ${detourText}`.replace('  ', ' ')
    : `km ${stop.alongKm.toFixed(1)} · ${detourText}`

  return (
    <div
      className={`border-4 px-3 py-3 text-black ${palette}${
        onClick ? ' cursor-pointer active:brightness-95' : ''
      }`}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-label={onClick ? `${stop.name}, ${stop.type}. Open map.` : undefined}
      onClick={onClick ? () => onClick(stop) : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onClick(stop)
              }
            }
          : undefined
      }
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <StopTypeTag type={stop.type} />
            {closed && (
              <span className="inline-block bg-black px-2 py-0.5 text-sm font-black text-white">
                CLOSED
              </span>
            )}
          </div>
          {reach && (
            <div
              className={`mt-2 font-black leading-none tabular-nums ${huge ? 'text-5xl' : 'text-4xl'}`}
            >
              {reach.main}
            </div>
          )}
          <div className={`font-black leading-tight ${huge ? 'text-2xl' : 'text-xl'} mt-2`}>
            {stop.name}
          </div>
          <div className="mt-1 text-base font-bold text-neutral-800">{routeLine}</div>
        </div>
        {reach && arrowDeg != null && (
          <div className="flex shrink-0 flex-col items-center gap-1">
            <DirectionArrow deg={arrowDeg} size={huge ? 72 : 52} />
            {side && <span className="text-sm font-black">{side}</span>}
          </div>
        )}
      </div>
      {hours && (
        <div className="mt-2 border-t-2 border-black/20 pt-2">
          <div
            className={`text-lg font-black ${hours.status === 'unknown' ? 'text-neutral-800' : ''}`}
          >
            {hours.status === 'unknown' ? 'Opening status unknown' : hours.label}
          </div>
          {hours.raw && (
            <div className="break-words text-sm font-semibold text-neutral-700">{hours.raw}</div>
          )}
        </div>
      )}
      {onClick && (
        <div className="mt-2 text-right text-sm font-black" aria-hidden>
          MAP →
        </div>
      )}
    </div>
  )
}

/** Arrow points up = ahead along the route; rotates clockwise toward the stop. */
function DirectionArrow({ deg, size }: { deg: number; size: number }) {
  return (
    <div
      className="shrink-0 text-black"
      style={{ width: size, height: size }}
      role="img"
      aria-label={`Direction: ${sideLabel(deg)?.toLowerCase() ?? 'unknown'} relative to the route ahead`}
    >
      <svg
        viewBox="0 0 100 100"
        width={size}
        height={size}
        style={{ transform: `rotate(${deg}deg)` }}
        aria-hidden
      >
        <path d="M50 6 L82 52 L62 52 L62 94 L38 94 L38 52 L18 52 Z" fill="currentColor" />
      </svg>
    </div>
  )
}
