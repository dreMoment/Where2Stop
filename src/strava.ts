import type { StravaAthlete, StravaRouteSummary } from '../shared/strava'

export type { StravaAthlete, StravaRouteSummary } from '../shared/strava'

export type StravaSessionResponse = {
  authenticated: boolean
  configured: boolean
  athlete: StravaAthlete | null
}

const RETURN_STAGE_KEY = 'strava_return_stage'
const RETURN_KIND_KEY = 'strava_return_kind'

export type StravaImportKind = 'variant' | 'segment'
export type StravaCallbackResult = {
  connected: boolean
  error: string | null
  returnTo: { stageId: string; kind: StravaImportKind } | null
}

async function readJson<T>(res: Response): Promise<T> {
  try {
    return (await res.json()) as T
  } catch {
    throw new Error(`Server returned an invalid response (${res.status}).`)
  }
}

export async function fetchStravaSession(): Promise<StravaSessionResponse> {
  try {
    const res = await fetch('/api/auth/session', { cache: 'no-store' })
    const type = res.headers.get('content-type') || ''
    if (!res.ok || !type.includes('application/json')) {
      return { authenticated: false, configured: false, athlete: null }
    }
    return readJson<StravaSessionResponse>(res)
  } catch {
    return { authenticated: false, configured: false, athlete: null }
  }
}

export async function logoutStrava(): Promise<void> {
  const res = await fetch('/api/auth/logout', { method: 'POST' })
  if (!res.ok) throw new Error('Could not disconnect Strava.')
}

export function rememberStravaReturn(stageId: string, kind: StravaImportKind) {
  sessionStorage.setItem(RETURN_STAGE_KEY, stageId)
  sessionStorage.setItem(RETURN_KIND_KEY, kind)
}

export function consumeStravaReturn(): { stageId: string; kind: StravaImportKind } | null {
  const stageId = sessionStorage.getItem(RETURN_STAGE_KEY)
  const kind = sessionStorage.getItem(RETURN_KIND_KEY)
  sessionStorage.removeItem(RETURN_STAGE_KEY)
  sessionStorage.removeItem(RETURN_KIND_KEY)
  if (!stageId) return null
  if (kind !== 'variant' && kind !== 'segment') return { stageId, kind: 'variant' }
  return { stageId, kind }
}

export function consumeStravaCallback(): StravaCallbackResult | null {
  const params = new URLSearchParams(window.location.search)
  const error = params.get('strava_error')
  const connected = params.get('strava') === 'connected'
  if (!error && !connected) return null
  const returnTo = consumeStravaReturn()
  window.history.replaceState({}, '', window.location.pathname)
  return { connected, error, returnTo }
}

export function startStravaConnect(stageId: string, kind: StravaImportKind) {
  rememberStravaReturn(stageId, kind)
  window.location.href = '/api/auth/strava'
}

export async function fetchStravaRoutes(): Promise<StravaRouteSummary[]> {
  const res = await fetch('/api/routes', { cache: 'no-store' })
  const data = await readJson<{ routes?: StravaRouteSummary[]; error?: string }>(res)
  if (!res.ok) throw new Error(data.error || 'Could not load Strava routes.')
  return data.routes || []
}

export async function downloadStravaRouteGpx(routeId: string, routeName: string): Promise<File> {
  const res = await fetch(`/api/routes/${encodeURIComponent(routeId)}/gpx`, {
    cache: 'no-store',
  })
  if (!res.ok) {
    let message = 'Could not download route GPX.'
    try {
      const data = await readJson<{ error?: string }>(res)
      if (data.error) message = data.error
    } catch {
      /* ignore */
    }
    throw new Error(message)
  }
  const xml = await res.text()
  const safe = routeName.replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '') || `strava-route-${routeId}`
  return new File([xml], `${safe}.gpx`, { type: 'application/gpx+xml' })
}

export function athleteLabel(athlete: StravaAthlete | null): string {
  if (!athlete) return 'Strava'
  const name = `${athlete.firstname} ${athlete.lastname}`.trim()
  return name || `Athlete ${athlete.id}`
}
