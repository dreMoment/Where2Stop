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
  importedRouteIds,
  onClose,
  onImported,
}: {
  stageId: string
  kind: StravaImportKind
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
    let cancelled = false

    void (async () => {
      let cached: StravaRouteSummary[] | null = null
      try {
        cached = await loadStravaRoutesCache()
        if (cancelled) return
        const session = await fetchStravaSession()
        if (cancelled) return
        setConfigured(session.configured)
        setAthlete(session.athlete)

        if (!session.configured) {
          setRoutes([])
          setError(null)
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
  }, [])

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

  async function disconnect() {
    setError(null)
    try {
      await logoutStrava()
      await clearStravaRoutesCache()
      setAthlete(null)
      setRoutes([])
      setQuery('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not disconnect Strava.')
    }
  }

  return (
    <div className="flex flex-col gap-3 border-4 border-[#fc4c02] bg-[#fff7f2] p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="m-0 text-xl font-black">Import from Strava</h3>
          <p className="m-0 mt-1 text-base font-semibold text-neutral-800">
            Pick a saved Strava route. The GPX is downloaded and stored on this phone for offline use.
          </p>
        </div>
        <BigButton className="!w-auto !min-h-12 shrink-0 px-3 text-base" onClick={onClose}>
          CLOSE
        </BigButton>
      </div>

      {error && (
        <div
          className="border-4 border-[#991b1b] bg-[#fee2e2] px-3 py-2 text-base font-bold text-[#7f1d1d]"
          role="alert"
        >
          Strava problem: {error}
        </div>
      )}

      {!configured && (
        <div className="flex flex-col gap-1">
          <p className="m-0 text-lg font-bold">
            Strava import isn't available on this server yet. Use + ADD GPX FILE instead.
          </p>
          {import.meta.env.DEV && (
            <p className="m-0 text-sm font-semibold text-neutral-700">
              Dev: set STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET (or STRAVA_UI_MOCK=1) and restart.
            </p>
          )}
        </div>
      )}

      {configured && !athlete && (
        <BigButton
          tone="dark"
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
            onClick={() => void disconnect()}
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
