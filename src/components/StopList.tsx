import type { Stop, StopType, TrackPoint } from '../types'
import { directionToStopDeg, formatKm, type LocatedPoint } from '../geo'
import { openingState } from '../hours'
import { formatReach, visibleStops } from '../reach'

export function StopList({
  stops,
  filter,
  fromKm,
  now,
  track,
  user,
  onStopClick,
}: {
  stops: Stop[]
  filter: 'all' | StopType
  fromKm?: number
  now?: Date
  track?: LocatedPoint[]
  user?: TrackPoint | null
  onStopClick?: (stop: Stop) => void
}) {
  const list = visibleStops(stops, filter, fromKm)
  const clock = now ?? new Date()

  if (list.length === 0) {
    return (
      <p className="text-lg font-semibold py-4">
        {fromKm != null ? 'No more stops ahead on this variant.' : 'No stops saved yet.'}
      </p>
    )
  }

  return (
    <ul className="flex flex-col gap-3">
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
  const arrowDeg =
    reach?.arrowDeg ??
    directionToStopDeg(stop, { track, user, fromKm })
  const palette = closed
    ? 'bg-gray-300 text-gray-600 border-gray-500'
    : stop.type === 'water'
      ? 'bg-[#dbeafe] text-black border-black'
      : 'bg-[#dcfce7] text-black border-black'
  const arrowSize = huge ? 88 : 56

  return (
    <div
      className={`border-4 px-3 py-3 ${palette}${onClick ? ' cursor-pointer active:opacity-80' : ''}`}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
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
          {reach && (
            <div className={huge ? 'text-5xl font-black leading-none' : 'text-3xl font-black leading-none'}>
              {reach.main}
            </div>
          )}
          <div className={`${huge ? 'text-2xl' : 'text-2xl'} font-black leading-tight ${reach ? 'mt-2' : ''}`}>
            {stop.name}
          </div>
          <div className="text-lg font-bold mt-1">
            {stop.type === 'water' ? 'WATER' : 'GROCERY'}
            {reach ? ` · ${reach.detail}` : ` · ${formatKm(stop.alongKm)} along route`}
            {closed ? ' · CLOSED' : ''}
          </div>
        </div>
        {arrowDeg != null && (
          <DirectionArrow deg={arrowDeg} size={arrowSize} />
        )}
      </div>
      {hours && (
        <>
          <div className="text-lg font-black mt-1">{hours.label}</div>
          {hours.raw && hours.status !== 'unknown' && (
            <div className="text-base font-semibold break-words">{hours.raw}</div>
          )}
        </>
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
      aria-label={`Direction ${Math.round(deg)} degrees from route ahead`}
      title="Up = ahead on route"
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
