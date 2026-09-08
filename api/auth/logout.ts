import type { ApiRequest, ApiResponse } from '../../lib/http.js'
import {
  LEGACY_SESSION_COOKIE,
  SESSION_COOKIE,
  clearCookie,
} from '../../lib/stravaServer.js'

export default function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    res.status(405).json({ error: 'Method not allowed' })
    return
  }
  clearCookie(res, req, SESSION_COOKIE)
  clearCookie(res, req, LEGACY_SESSION_COOKIE)
  res.status(200).json({ ok: true })
}
