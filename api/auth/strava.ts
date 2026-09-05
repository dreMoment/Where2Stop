import type { ApiRequest, ApiResponse } from '../../lib/http.js'
import {
  OAUTH_STATE_COOKIE,
  callbackUrl,
  clientId,
  setCookie,
  stravaConfigured,
} from '../../lib/stravaServer.js'

export default function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    res.status(405).json({ error: 'Method not allowed' })
    return
  }
  if (!stravaConfigured()) {
    res.status(503).json({
      error: 'Strava is not configured. Set STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET.',
    })
    return
  }

  const state = crypto.randomUUID()
  setCookie(res, req, OAUTH_STATE_COOKIE, state, 60 * 10)

  const url = new URL('https://www.strava.com/oauth/authorize')
  url.searchParams.set('client_id', clientId())
  url.searchParams.set('redirect_uri', callbackUrl(req))
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('approval_prompt', 'auto')
  url.searchParams.set('scope', 'read,read_all')
  url.searchParams.set('state', state)

  res.writeHead(307, { Location: url.toString() })
  res.end()
}
