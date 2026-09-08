import { describe, expect, it } from 'vitest'
import type { ApiRequest } from '../lib/http'
import {
  LEGACY_OAUTH_STATE_COOKIE,
  LEGACY_SESSION_COOKIE,
  OAUTH_STATE_COOKIE,
  SESSION_COOKIE,
  decodePolyline,
  parseCookieHeader,
  parseStravaJson,
  pointsToGpx,
  requestOrigin,
} from '../lib/stravaServer'

describe('Strava server helpers', () => {
  it('preserves route ids larger than Number.MAX_SAFE_INTEGER', () => {
    const parsed = parseStravaJson<{ id: string; nested: string[] }>(
      '{"id":12345678901234567,"nested":[98765432109876543]}',
    )
    expect(parsed).toEqual({ id: '12345678901234567', nested: ['98765432109876543'] })
  })

  it('decodes a standard encoded polyline and rejects truncated data', () => {
    expect(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@')).toEqual([
      { lat: 38.5, lon: -120.2 },
      { lat: 40.7, lon: -120.95 },
      { lat: 43.252, lon: -126.453 },
    ])
    expect(() => decodePolyline('_p~iF')).toThrow('Invalid encoded polyline')
  })

  it('escapes generated GPX and ignores malformed cookie encoding', () => {
    const gpx = pointsToGpx('A&B <route>', [{ lat: 1, lon: 2 }])
    expect(gpx).toContain('<name>A&amp;B &lt;route&gt;</name>')
    expect(gpx).toContain('creator="where2stop"')
    expect(parseCookieHeader('good=value; broken=%E0%A4%A')).toEqual({ good: 'value' })
  })

  it('renames session cookies to where2stop and keeps the previous names for fallback', () => {
    expect(SESSION_COOKIE).toBe('where2stop_strava_session')
    expect(OAUTH_STATE_COOKIE).toBe('where2stop_strava_oauth_state')
    expect(LEGACY_SESSION_COOKIE).toBe('race_stops_strava_session')
    expect(LEGACY_OAUTH_STATE_COOKIE).toBe('race_stops_strava_oauth_state')
  })

  it('validates the callback origin headers', () => {
    const request = {
      headers: { host: 'where2stop.example', 'x-forwarded-proto': 'https' },
      query: {},
    } as ApiRequest
    expect(requestOrigin(request)).toBe('https://where2stop.example')
    expect(() =>
      requestOrigin({ headers: { host: 'evil.example/path' }, query: {} } as ApiRequest),
    ).toThrow('Invalid host header')
  })
})
