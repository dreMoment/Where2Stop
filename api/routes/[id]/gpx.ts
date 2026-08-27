import type { VercelRequest, VercelResponse } from '@vercel/node'
import { requireSession, stravaConfigured, stravaFetch } from '../../../../lib/stravaServer'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' })
    return
  }
  if (!stravaConfigured()) {
    res.status(503).json({ error: 'Strava is not configured.' })
    return
  }

  const id = typeof req.query.id === 'string' ? req.query.id : ''
  if (!/^\d+$/.test(id)) {
    res.status(400).json({ error: 'Invalid route id.' })
    return
  }

  const session = await requireSession(req, res)
  if (!session) return

  try {
    const apiRes = await stravaFetch(session.accessToken, `/routes/${id}/export_gpx`)
    if (!apiRes.ok) {
      const text = await apiRes.text()
      let message = `Strava GPX export failed (${apiRes.status})`
      try {
        const parsed = JSON.parse(text) as { message?: string }
        if (parsed.message) message = parsed.message
      } catch {
        /* keep default */
      }
      res.status(apiRes.status === 404 ? 404 : 502).json({ error: message })
      return
    }

    const gpx = await apiRes.text()
    if (!gpx.includes('<gpx') && !gpx.includes('<GPX')) {
      res.status(502).json({ error: 'Strava did not return GPX for this route.' })
      return
    }

    res.setHeader('Content-Type', 'application/gpx+xml; charset=utf-8')
    res.setHeader('Cache-Control', 'private, no-store')
    res.status(200).send(gpx)
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Could not download route GPX.',
    })
  }
}
