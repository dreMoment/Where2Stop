import type { Stop, StopType } from '../types'
import { formatKm } from '../geo'

export function StopList({
  stops,
  filter,
  fromKm,
}: {
  stops: Stop[]
  filter: 'all' | StopType
  fromKm?: number
}) {
  const list = stops.filter((s) => {
    if (filter !== 'all' && s.type !== filter) return false
    if (fromKm != null && s.alongKm + 0.05 < fromKm) return false
    return true
  })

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
        <li
          key={stop.osmId}
          className={`border-4 border-black px-3 py-3 ${
            stop.type === 'water' ? 'bg-[#dbeafe]' : 'bg-[#dcfce7]'
          }`}
        >
          <div className="text-2xl font-black leading-tight">{stop.name}</div>
          <div className="text-lg font-bold mt-1">
            {stop.type === 'water' ? 'WATER' : 'GROCERY'} · {formatKm(stop.alongKm)} along
            {fromKm != null ? ` · ${formatKm(Math.max(0, stop.alongKm - fromKm))} ahead` : ''}
          </div>
          <div className="text-base font-semibold">{stop.distFromRouteM} m off route</div>
        </li>
      ))}
    </ul>
  )
}
