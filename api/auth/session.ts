import type { ApiRequest, ApiResponse } from '../../lib/http.js'
import {
  readSession,
  refreshSessionIfNeeded,
  stravaConfigured,
} from '../../lib/stravaServer.js'

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    res.status(405).json({ error: 'Method not allowed' })
    return
  }

  const configured = stravaConfigured()
  const session = readSession(req)
  if (!session) {
    res.status(200).json({ authenticated: false, configured, athlete: null })
    return
  }

  try {
    const live = await refreshSessionIfNeeded(req, res, session)
    res.status(200).json({
      authenticated: true,
      configured,
      athlete: live.athlete,
    })
  } catch {
    res.status(200).json({ authenticated: false, configured, athlete: null })
  }
}
