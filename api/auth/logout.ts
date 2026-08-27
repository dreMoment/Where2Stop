import type { VercelRequest, VercelResponse } from '@vercel/node'
import { SESSION_COOKIE, clearCookie } from '../../lib/stravaServer.js'

export default function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' })
    return
  }
  clearCookie(res, req, SESSION_COOKIE)
  res.status(200).json({ ok: true })
}
