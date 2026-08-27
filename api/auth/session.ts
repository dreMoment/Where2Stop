import type { VercelRequest, VercelResponse } from '@vercel/node'
import {
  readSession,
  refreshSessionIfNeeded,
  stravaConfigured,
} from '../../lib/stravaServer.js'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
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
