import type { Stop, StopType, TrackPoint } from '../types'
import { formatKm, type LocatedPoint } from '../geo'
import { openingState } from '../hours'
import { formatFromYou, formatReach, formatRouteError, visibleStops } from '../reach'

export function StopList({
  stops,
  filter,
  fromKm,
  now,
  track,
  user,
}: {
  stops: Stop[]
  filter: 'all' | StopType
  fromKm?: number
  now?: Date
  track?: LocatedPoint[]
  user?: TrackPoint | null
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
          <StopCard stop={stop} fromKm={fromKm} now={clock} track={track} user={user} />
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
}: {
  stop: Stop
  fromKm?: number
  now?: Date
  huge?: boolean
  track?: LocatedPoint[]
  user?: TrackPoint | null
}) {
  const hours = stop.type === 'grocery' ? openingState(stop.openingHours, now) : null
  const closed = hours?.status === 'closed'
  const reach = fromKm != null ? formatReach(stop, fromKm, { track, user }) : null
  const relativeError = reach
    ? reach.error
    : [
        formatRouteError(stop, track),
        user ? formatFromYou(stop, user) : null,
      ]
        .filter(Boolean)
        .join(' · ')
  const palette = closed
    ? 'bg-gray-300 text-gray-600 border-gray-500'
    : stop.type === 'water'
      ? 'bg-[#dbeafe] text-black border-black'
      : 'bg-[#dcfce7] text-black border-black'

  return (
    <div className={`border-4 px-3 py-3 ${palette}`}>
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
      <div className={`font-black mt-1 ${huge ? 'text-2xl leading-tight' : 'text-xl leading-tight'}`}>
        {relativeError}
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
