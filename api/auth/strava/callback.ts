import type { ApiRequest, ApiResponse } from '../../../lib/http.js'
import {
  LEGACY_OAUTH_STATE_COOKIE,
  OAUTH_STATE_COOKIE,
  callbackUrl,
  clearCookie,
  exchangeToken,
  readCookies,
  requestOrigin,
  stravaConfigured,
  writeSession,
} from '../../../lib/stravaServer.js'

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    res.status(405).json({ error: 'Method not allowed' })
    return
  }

  const origin = requestOrigin(req)
  const fail = (message: string) => {
    clearCookie(res, req, OAUTH_STATE_COOKIE)
    clearCookie(res, req, LEGACY_OAUTH_STATE_COOKIE)
    res.writeHead(307, {
      Location: `${origin}/?strava_error=${encodeURIComponent(message)}`,
    })
    res.end()
  }

  if (!stravaConfigured()) {
    fail('Strava is not configured on the server.')
    return
  }

  const code = typeof req.query.code === 'string' ? req.query.code : ''
  const state = typeof req.query.state === 'string' ? req.query.state : ''
  const error = typeof req.query.error === 'string' ? req.query.error : ''
  if (error) {
    fail(error === 'access_denied' ? 'Strava access was denied.' : `Strava error: ${error}`)
    return
  }
  if (!code || !state) {
    fail('Missing OAuth code or state.')
    return
  }

  const cookies = readCookies(req)
  const expected = cookies[OAUTH_STATE_COOKIE] || cookies[LEGACY_OAUTH_STATE_COOKIE]
  clearCookie(res, req, OAUTH_STATE_COOKIE)
  clearCookie(res, req, LEGACY_OAUTH_STATE_COOKIE)
  if (!expected || expected !== state) {
    fail('OAuth state mismatch. Try connecting again.')
    return
  }

  try {
    const session = await exchangeToken({
      code,
      grant_type: 'authorization_code',
      redirect_uri: callbackUrl(req),
    })
    writeSession(res, req, session)
    res.writeHead(307, { Location: `${origin}/?strava=connected` })
    res.end()
  } catch (err) {
    fail(err instanceof Error ? err.message : 'Strava login failed')
  }
}
