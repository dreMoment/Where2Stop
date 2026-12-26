import type { Stop, StopType, TrackPoint } from '../types'
import { type LocatedPoint } from '../geo'
import { isBackup } from '../food'
import {
  detourText,
  formatDist,
  formatShort,
  kindText,
  sideLabel,
  stopFacts,
} from '../stopText'
import { openingState } from '../hours'
import {
  arrivalAt,
  closedOnArrival,
  formatReach,
  isBehind,
  reachKm,
  visibleStops,
} from '../reach'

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

export function StopTypeTag({ type, label }: { type: StopType; label?: string }) {
  return (
    <span
      className={`inline-block px-2 py-0.5 text-sm font-black tracking-wide text-white ${
        type === 'water' ? 'bg-[#1d4ed8]' : 'bg-[#15803d]'
      }`}
    >
      {label ?? (type === 'water' ? 'WATER' : 'GROCERY')}
    </span>
  )
}

export function StopCard({
  stop,
  fromKm,
  now,
  huge = false,
  tagLabel,
  badge,
  distanceLabel = 'to reach',
  notice,
  track,
  user,
  onClick,
}: {
  stop: Stop
  fromKm?: number
  now?: Date
  huge?: boolean
  /** Replaces the WATER/GROCERY tag text, e.g. "NEXT WATER". */
  tagLabel?: string
  /** Small black badge next to the tag, e.g. "COMES FIRST". */
  badge?: string
  /** Says what the big number is measured from. */
  distanceLabel?: string
  /** Warning shown at the bottom of the card. */
  notice?: string
  track?: LocatedPoint[]
  user?: TrackPoint | null
  onClick?: (stop: Stop) => void
}) {
  const hours = stop.type === 'grocery' ? openingState(stop.openingHours, now) : null
  const closedNow = hours?.status === 'closed'
  // On a ride it matters whether the shop is open when you get there, not now.
  const riding = fromKm != null && now != null && !isBehind(stop, fromKm)
  const closed = riding ? closedOnArrival(stop, fromKm, now) : closedNow
  const arrivalText =
    riding && hours && hours.status !== 'unknown' && closed !== closedNow
      ? `${closed ? 'Closed' : 'Open'} when you arrive (~${clockText(arrivalAt(stop, fromKm, now))})`
      : null
  const reach = fromKm != null ? formatReach(stop, fromKm, { track, user }) : null
  // A live bearing only means something with GPS and when the stop is close.
  const arrowDeg =
    reach && user && fromKm != null && reachKm(stop, fromKm) <= NEAR_ARROW_KM ? reach.arrowDeg : null
  const side = sideLabel(arrowDeg)
  // Thick left edge in the type colour makes long lists quick to scan.
  const palette = closed
    ? 'bg-neutral-200 border-black border-l-[12px] border-l-neutral-500'
    : stop.type === 'water'
      ? 'bg-[#dbeafe] border-black border-l-[12px] border-l-[#1d4ed8]'
      : 'bg-[#dcfce7] border-black border-l-[12px] border-l-[#15803d]'
  const unknownHours = hours?.status === 'unknown'
  const backup = isBackup(stop)
  const kind = kindText(stop)

  const totalKm = fromKm != null ? reachKm(stop, fromKm) : 0
  const onRouteKm = fromKm != null ? Math.abs(stop.alongKm - fromKm) : 0
  const mainText = reach ? `${formatDist(totalKm)}${reach.back ? ' behind' : ''}` : null
  // Only repeat the on-route distance when it differs enough to matter.
  const routeLine = reach
    ? `${totalKm - onRouteKm >= 0.5 ? `${formatShort(onRouteKm)} on route · ` : ''}${detourText(stop)}`
    : stopFacts(stop)
  const hoursText = hours
    ? hours.status === 'unknown'
      ? 'Opening status unknown'
      : hours.label
    : null
  const spoken = [
    `${stop.name}, ${stop.type}${closed ? ', closed' : ''}`,
    kind,
    backup ? 'Backup only' : null,
    reach ? `${mainText} ${reach.back ? '' : distanceLabel}`.trim() : null,
    routeLine,
    side ? `Direction: ${side.toLowerCase()}` : null,
    arrivalText,
    hoursText,
    notice,
    'Open map',
  ]
    .filter(Boolean)
    .join('. ')

  return (
    <div
      className={`border-4 px-3 py-3 text-black ${palette}${badge ? ' shadow-[6px_6px_0_0_#000]' : ''}${
        onClick ? ' cursor-pointer active:brightness-95' : ''
      }`}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-label={onClick ? spoken : undefined}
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
            <StopTypeTag type={stop.type} label={tagLabel} />
            {badge && (
              <span className="inline-block border-2 border-black bg-[#fde047] px-1.5 py-0 text-sm font-black text-black">
                {badge}
              </span>
            )}
            {backup && (
              <span className="inline-block border-2 border-black bg-white px-1.5 py-0 text-sm font-black text-black">
                BACKUP
              </span>
            )}
            {closed && (
              <span className="inline-block bg-black px-2 py-0.5 text-sm font-black text-white">
                CLOSED
              </span>
            )}
            {unknownHours && (
              <span className="inline-block border-2 border-[#92400e] bg-[#fef3c7] px-1.5 py-0 text-sm font-black text-[#78350f]">
                HOURS UNKNOWN
              </span>
            )}
          </div>
          {reach && (
            <div className="mt-2 font-black">
              <div className={`leading-none tabular-nums ${huge ? 'text-5xl' : 'text-4xl'}`}>{mainText}</div>
              {!reach.back && (
                <div className="mt-1 text-sm uppercase tracking-wide text-neutral-800">{distanceLabel}</div>
              )}
            </div>
          )}
          <div className="mt-1.5 flex items-start justify-between gap-2">
            <span className="text-xl font-black leading-tight">{stop.name}</span>
            {onClick && arrowDeg == null && (
              <span className="shrink-0 text-2xl font-black leading-none" aria-hidden>
                →
              </span>
            )}
          </div>
          {kind && <div className="mt-0.5 text-base font-black">{kind}</div>}
          <div className="mt-0.5 text-base font-bold text-neutral-800">{routeLine}</div>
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
          {arrivalText && <div className="text-lg font-black">{arrivalText}</div>}
          <div className={`${arrivalText ? 'text-base' : 'text-lg'} font-black ${hours.status === 'unknown' ? 'text-neutral-800' : ''}`}>
            {arrivalText ? `Now: ${hoursText}` : hoursText}
          </div>
          {hours.raw && hours.status === 'unknown' && !huge && (
            <div className="break-words text-sm font-semibold text-neutral-700">{hours.raw}</div>
          )}
        </div>
      )}
      {notice && (
        <div className="mt-2 border-4 border-black bg-[#fde047] px-2 py-1.5 text-lg font-black leading-tight">
          {notice}
        </div>
      )}
    </div>
  )
}

function clockText(date: Date): string {
  return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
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
