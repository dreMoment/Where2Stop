import { useEffect, useMemo, useState } from 'react'
import {
  clearStravaRoutesCache,
  loadStravaRoutesCache,
  saveStravaRoutesCache,
} from '../db'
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
import { BigButton } from './BigButton'

export function StravaImportPanel({
  stageId,
  kind,
  open,
  importedRouteIds,
  onClose,
  onImported,
}: {
  stageId: string
  kind: StravaImportKind
  open: boolean
  /** Strava route IDs already saved as local GPX — hidden from the list. */
  importedRouteIds: ReadonlySet<string>
  onClose: () => void
  onImported: (file: File, meta: { stravaRouteId: string }) => void | Promise<void>
}) {
  const [configured, setConfigured] = useState(true)
  const [athlete, setAthlete] = useState<StravaAthlete | null>(null)
  const [routes, setRoutes] = useState<StravaRouteSummary[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [importingId, setImportingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setQuery('')

    void (async () => {
      setError(null)
      setLoading(false)
      setRefreshing(false)

      const cached = await loadStravaRoutesCache()
      if (cancelled) return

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

        const hadCache = Boolean(cached && cached.length > 0)
        if (hadCache && cached) {
          // Show the last list immediately; refresh in the background.
          setRoutes(cached)
          setRefreshing(true)
        } else {
          setLoading(true)
        }

        const list = await fetchStravaRoutes()
        if (cancelled) return
        setRoutes(list)
        await saveStravaRoutesCache(list)
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Could not load Strava.')
          // Keep the cached list visible when a background refresh fails.
          if (!(cached && cached.length > 0)) setRoutes([])
        }
      } finally {
        if (!cancelled) {
          setLoading(false)
          setRefreshing(false)
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [open])

  const visibleRoutes = useMemo(
    () => routes.filter((route) => !importedRouteIds.has(route.id)),
    [routes, importedRouteIds],
  )

  const normalizedQuery = query.trim().toLowerCase()
  const filteredRoutes = useMemo(
    () =>
      normalizedQuery === ''
        ? visibleRoutes
        : visibleRoutes.filter((route) => route.name.toLowerCase().includes(normalizedQuery)),
    [visibleRoutes, normalizedQuery],
  )

  if (!open) return null

  const title = kind === 'variant' ? 'Import variant from Strava' : 'Import mandatory GPX from Strava'
  const showInitialLoading = loading && visibleRoutes.length === 0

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
          disabled={loading || refreshing}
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
              void logoutStrava().then(async () => {
                setAthlete(null)
                setRoutes([])
                setQuery('')
                await clearStravaRoutesCache()
              })
            }}
          >
            DISCONNECT STRAVA
          </BigButton>
        </div>
      )}

      {showInitialLoading && <p className="text-lg font-bold m-0">Loading Strava routes…</p>}
      {refreshing && visibleRoutes.length > 0 && (
        <p className="text-base font-semibold m-0 opacity-80">Updating routes…</p>
      )}

      {!showInitialLoading && athlete && visibleRoutes.length === 0 && !error && (
        <p className="text-base font-semibold m-0">
          {routes.length > 0
            ? 'All Strava routes on this account are already saved locally.'
            : 'No saved routes on this Strava account.'}
        </p>
      )}

      {!showInitialLoading && athlete && visibleRoutes.length > 0 && (
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search routes by name"
          className="w-full min-h-14 text-xl font-bold px-3 border-4 border-black bg-white"
          aria-label="Search Strava routes by name"
        />
      )}

      {!showInitialLoading &&
        athlete &&
        visibleRoutes.length > 0 &&
        filteredRoutes.length === 0 && (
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
