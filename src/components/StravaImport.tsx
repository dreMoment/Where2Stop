import { useEffect, useState } from 'react'
import { BigButton } from './BigButton'
import { formatKm } from '../geo'
import {
  athleteLabel,
  downloadStravaRouteGpx,
  fetchStravaRoutes,
  fetchStravaSession,
  logoutStrava,
  startStravaConnect,
  type StravaAthlete,
  type StravaImportKind,
  type StravaRouteSummary,
} from '../strava'

export function StravaImportPanel({
  stageId,
  kind,
  open,
  onClose,
  onImported,
}: {
  stageId: string
  kind: StravaImportKind
  open: boolean
  onClose: () => void
  onImported: (file: File, meta: { stravaRouteId: string }) => void | Promise<void>
}) {
  const [configured, setConfigured] = useState(true)
  const [athlete, setAthlete] = useState<StravaAthlete | null>(null)
  const [routes, setRoutes] = useState<StravaRouteSummary[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [importingId, setImportingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    setError(null)
    setQuery('')
    void (async () => {
      try {
        const session = await fetchStravaSession()
        if (cancelled) return
        setConfigured(session.configured)
        setAthlete(session.athlete)
        if (!session.configured) {
          setRoutes([])
          setError('Strava is not configured on the server yet.')
          return
        }
        if (!session.authenticated) {
          setRoutes([])
          return
        }
        const list = await fetchStravaRoutes()
        if (!cancelled) setRoutes(list)
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not load Strava.')
          setRoutes([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [open])

  if (!open) return null

  const title = kind === 'variant' ? 'Import variant from Strava' : 'Import mandatory GPX from Strava'
  const normalizedQuery = query.trim().toLowerCase()
  const filteredRoutes =
    normalizedQuery === ''
      ? routes
      : routes.filter((route) => route.name.toLowerCase().includes(normalizedQuery))

  async function importRoute(route: StravaRouteSummary) {
    setImportingId(route.id)
    setError(null)
    try {
      const file = await downloadStravaRouteGpx(route.id, route.name)
      await onImported(file, { stravaRouteId: route.id })
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed')
    } finally {
      setImportingId(null)
    }
  }

  return (
    <div className="border-4 border-[#fc4c02] bg-[#fff7f2] p-3 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-xl font-black m-0">{title}</h3>
          <p className="text-base font-semibold m-0 mt-1">
            Pick a saved Strava route. The GPX is downloaded and stored on this phone for offline use.
          </p>
        </div>
        <BigButton className="!w-auto !min-h-12 shrink-0" onClick={onClose}>
          CLOSE
        </BigButton>
      </div>

      {error && (
        <div className="bg-red-200 border-4 border-black px-3 py-2 text-base font-bold">{error}</div>
      )}

      {!configured && (
        <p className="text-base font-semibold m-0">
          Add STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET on Vercel (or run `vercel dev` locally), and set
          the Strava Authorization Callback Domain to this app host.
        </p>
      )}

      {configured && !athlete && (
        <BigButton
          tone="warn"
          disabled={loading}
          onClick={() => startStravaConnect(stageId, kind)}
        >
          CONNECT WITH STRAVA
        </BigButton>
      )}

      {athlete && (
        <div className="flex flex-col gap-2">
          <div className="text-base font-bold">
            Connected as {athleteLabel(athlete)}
          </div>
          <BigButton
            onClick={() => {
              void logoutStrava().then(() => {
                setAthlete(null)
                setRoutes([])
                setQuery('')
              })
            }}
          >
            DISCONNECT STRAVA
          </BigButton>
        </div>
      )}

      {loading && <p className="text-lg font-bold m-0">Loading Strava routes…</p>}

      {!loading && athlete && routes.length === 0 && !error && (
        <p className="text-base font-semibold m-0">No saved routes on this Strava account.</p>
      )}

      {!loading && athlete && routes.length > 0 && (
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search routes by name"
          className="w-full min-h-14 text-xl font-bold px-3 border-4 border-black bg-white"
          aria-label="Search Strava routes by name"
        />
      )}

      {!loading && athlete && routes.length > 0 && filteredRoutes.length === 0 && (
        <p className="text-base font-semibold m-0">No routes match “{query.trim()}”.</p>
      )}

      {filteredRoutes.map((route) => (
        <div key={route.id} className="border-4 border-black bg-white p-3 flex flex-col gap-2">
          <div className="text-xl font-black leading-tight">{route.name}</div>
          <div className="text-base font-semibold">
            {formatKm(route.distanceKm)} · {Math.round(route.elevationGainM)} m up
            {route.isPrivate ? ' · private' : ''}
          </div>
          {route.description && (
            <div className="text-sm font-semibold opacity-80">{route.description}</div>
          )}
          <BigButton
            tone="dark"
            disabled={importingId !== null}
            onClick={() => void importRoute(route)}
          >
            {importingId === route.id ? 'SAVING GPX…' : 'SAVE GPX LOCALLY'}
          </BigButton>
        </div>
      ))}
    </div>
  )
}
