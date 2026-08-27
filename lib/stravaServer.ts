import { createHmac, timingSafeEqual } from 'node:crypto'
import type { VercelRequest, VercelResponse } from '@vercel/node'

export const SESSION_COOKIE = 'race_stops_strava_session'
export const OAUTH_STATE_COOKIE = 'race_stops_strava_oauth_state'
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 30

export type StravaAthlete = {
  id: number
  firstname: string
  lastname: string
}

export type StravaSession = {
  accessToken: string
  refreshToken: string
  expiresAt: number
  athlete: StravaAthlete
}

export type StravaRouteSummary = {
  id: string
  name: string
  description: string
  distanceKm: number
  elevationGainM: number
  estimatedSeconds: number | null
  isPrivate: boolean
  updatedAt: string
  source: 'strava'
}

export function stravaConfigured(): boolean {
  return Boolean(process.env.STRAVA_CLIENT_ID && process.env.STRAVA_CLIENT_SECRET)
}

export function clientId(): string {
  const id = process.env.STRAVA_CLIENT_ID
  if (!id) throw new Error('STRAVA_CLIENT_ID is not set')
  return id
}

export function clientSecret(): string {
  const secret = process.env.STRAVA_CLIENT_SECRET
  if (!secret) throw new Error('STRAVA_CLIENT_SECRET is not set')
  return secret
}

function signingSecret(): string {
  return process.env.STRAVA_SESSION_SECRET || clientSecret()
}

function b64url(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url')
}

function fromB64url(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8')
}

function sign(payload: string): string {
  return createHmac('sha256', signingSecret()).update(payload).digest('base64url')
}

function seal(value: unknown): string {
  const payload = b64url(JSON.stringify(value))
  return `${payload}.${sign(payload)}`
}

function open<T>(token: string): T | null {
  const [payload, signature] = token.split('.')
  if (!payload || !signature) return null
  const expected = sign(payload)
  const a = Buffer.from(signature)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  try {
    return JSON.parse(fromB64url(payload)) as T
  } catch {
    return null
  }
}

function parseCookieHeader(header: string | undefined): Record<string, string> {
  if (!header) return {}
  const out: Record<string, string> = {}
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx < 0) continue
    const key = part.slice(0, idx).trim()
    const value = part.slice(idx + 1).trim()
    if (!key) continue
    out[key] = decodeURIComponent(value)
  }
  return out
}

export function readCookies(req: VercelRequest): Record<string, string> {
  return parseCookieHeader(req.headers.cookie)
}

function cookieSecure(req: VercelRequest): boolean {
  const proto = (req.headers['x-forwarded-proto'] as string | undefined) ?? 'http'
  return proto === 'https'
}

export function setCookie(
  res: VercelResponse,
  req: VercelRequest,
  name: string,
  value: string,
  maxAgeSec: number,
) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`,
  ]
  if (cookieSecure(req)) parts.push('Secure')
  const prev = res.getHeader('Set-Cookie')
  const next = Array.isArray(prev) ? [...prev, parts.join('; ')] : prev ? [String(prev), parts.join('; ')] : [parts.join('; ')]
  res.setHeader('Set-Cookie', next)
}

export function clearCookie(res: VercelResponse, req: VercelRequest, name: string) {
  setCookie(res, req, name, '', 0)
}

export function writeSession(res: VercelResponse, req: VercelRequest, session: StravaSession) {
  setCookie(res, req, SESSION_COOKIE, seal(session), SESSION_MAX_AGE_SEC)
}

export function readSession(req: VercelRequest): StravaSession | null {
  const raw = readCookies(req)[SESSION_COOKIE]
  if (!raw) return null
  const session = open<StravaSession>(raw)
  if (!session?.accessToken || !session.refreshToken || !session.athlete?.id) return null
  return session
}

export function requestOrigin(req: VercelRequest): string {
  const proto = (req.headers['x-forwarded-proto'] as string | undefined) ?? 'http'
  const host = req.headers['x-forwarded-host'] ?? req.headers.host
  if (!host) throw new Error('Missing host header')
  return `${proto}://${host}`
}

export function callbackUrl(req: VercelRequest): string {
  return `${requestOrigin(req)}/api/auth/strava/callback`
}

export async function exchangeToken(
  body: Record<string, string>,
  fallbackAthlete?: StravaAthlete,
) {
  const res = await fetch('https://www.strava.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: clientId(),
      client_secret: clientSecret(),
      ...body,
    }),
  })
  const data = (await res.json()) as {
    message?: string
    errors?: unknown
    access_token?: string
    refresh_token?: string
    expires_at?: number
    athlete?: { id: number; firstname?: string; lastname?: string }
  }
  if (!res.ok || !data.access_token || !data.refresh_token || !data.expires_at) {
    throw new Error(data.message || 'Strava token exchange failed')
  }
  const athleteFromToken = data.athlete?.id
    ? {
        id: data.athlete.id,
        firstname: data.athlete.firstname || '',
        lastname: data.athlete.lastname || '',
      }
    : null
  const athlete = athleteFromToken || fallbackAthlete
  if (!athlete) {
    throw new Error('Strava token exchange did not include athlete profile')
  }
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: data.expires_at,
    athlete,
  } satisfies StravaSession
}

export async function refreshSessionIfNeeded(
  req: VercelRequest,
  res: VercelResponse,
  session: StravaSession,
): Promise<StravaSession> {
  const skewSec = 60
  if (session.expiresAt > Math.floor(Date.now() / 1000) + skewSec) return session
  const next = await exchangeToken(
    {
      grant_type: 'refresh_token',
      refresh_token: session.refreshToken,
    },
    session.athlete,
  )
  writeSession(res, req, next)
  return next
}

export async function requireSession(
  req: VercelRequest,
  res: VercelResponse,
): Promise<StravaSession | null> {
  const session = readSession(req)
  if (!session) {
    res.status(401).json({ error: 'Connect Strava to load your routes.' })
    return null
  }
  try {
    return await refreshSessionIfNeeded(req, res, session)
  } catch (err) {
    clearCookie(res, req, SESSION_COOKIE)
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Strava session expired. Connect again.',
    })
    return null
  }
}

type StravaRouteApi = {
  id: number | string
  name?: string
  description?: string | null
  distance?: number
  elevation_gain?: number
  estimated_moving_time?: number | null
  private?: boolean
  updated_at?: string
  timestamp?: number
  map?: { polyline?: string | null; summary_polyline?: string | null }
}

/** Strava route ids exceed JS safe integers — keep 16+ digit numbers as strings. */
export function parseStravaJson<T>(text: string): T {
  const safe = text.replace(/([:\[,]\s*)(-?\d{16,})(\s*[,\}\]])/g, '$1"$2"$3')
  return JSON.parse(safe) as T
}

export function mapRoute(route: StravaRouteApi): StravaRouteSummary {
  return {
    id: String(route.id),
    name: route.name?.trim() || `Route ${route.id}`,
    description: (route.description || '').trim(),
    distanceKm: (route.distance || 0) / 1000,
    elevationGainM: route.elevation_gain || 0,
    estimatedSeconds: route.estimated_moving_time ?? null,
    isPrivate: Boolean(route.private),
    updatedAt: route.updated_at || (route.timestamp ? new Date(route.timestamp * 1000).toISOString() : new Date().toISOString()),
    source: 'strava',
  }
}

export async function stravaFetch(accessToken: string, path: string, init?: RequestInit) {
  const res = await fetch(`https://www.strava.com/api/v3${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  })
  return res
}

/** Decode Google encoded polyline into lat/lon pairs. */
export function decodePolyline(encoded: string): Array<{ lat: number; lon: number }> {
  const points: Array<{ lat: number; lon: number }> = []
  let index = 0
  let lat = 0
  let lon = 0
  while (index < encoded.length) {
    let result = 0
    let shift = 0
    let b: number
    do {
      b = encoded.charCodeAt(index++) - 63
      result |= (b & 0x1f) << shift
      shift += 5
    } while (b >= 0x20)
    lat += result & 1 ? ~(result >> 1) : result >> 1

    result = 0
    shift = 0
    do {
      b = encoded.charCodeAt(index++) - 63
      result |= (b & 0x1f) << shift
      shift += 5
    } while (b >= 0x20)
    lon += result & 1 ? ~(result >> 1) : result >> 1

    points.push({ lat: lat / 1e5, lon: lon / 1e5 })
  }
  return points
}

export function pointsToGpx(
  name: string,
  points: Array<{ lat: number; lon: number; ele?: number }>,
): string {
  const escaped = name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const trkpts = points
    .map((p) => {
      const ele = p.ele != null && Number.isFinite(p.ele) ? `<ele>${p.ele}</ele>` : ''
      return `<trkpt lat="${p.lat}" lon="${p.lon}">${ele}</trkpt>`
    })
    .join('')
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="race-stops" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>${escaped}</name><trkseg>${trkpts}</trkseg></trk>
</gpx>`
}
