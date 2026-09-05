import type { ApiRequest, ApiResponse } from '../../../lib/http.js'
import {
  decodePolyline,
  parseStravaJson,
  pointsToGpx,
  requireSession,
  stravaConfigured,
  stravaFetch,
} from '../../../lib/stravaServer.js'

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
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
    if (apiRes.ok) {
      const gpx = await apiRes.text()
      if (gpx.includes('<gpx') || gpx.includes('<GPX')) {
        res.setHeader('Content-Type', 'application/gpx+xml; charset=utf-8')
        res.setHeader('Cache-Control', 'private, no-store')
        res.status(200).send(gpx)
        return
      }
    }

    // Fallback: some routes 404 on export_gpx; rebuild GPX from route polyline.
    const detailRes = await stravaFetch(session.accessToken, `/routes/${id}`)
    if (!detailRes.ok) {
      const text = await detailRes.text()
      let message = `Strava GPX export failed (${apiRes.status})`
      try {
        const parsed = JSON.parse(text) as { message?: string }
        if (parsed.message) message = parsed.message
      } catch {
        /* keep default */
      }
      res.status(detailRes.status === 404 ? 404 : 502).json({ error: message })
      return
    }

    const detail = parseStravaJson<{
      name?: string
      map?: { polyline?: string | null; summary_polyline?: string | null }
    }>(await detailRes.text())
    const encoded = detail.map?.polyline || detail.map?.summary_polyline
    if (!encoded) {
      res.status(502).json({
        error: 'Strava has no GPX or polyline for this route.',
      })
      return
    }
    const points = decodePolyline(encoded)
    if (points.length < 2) {
      res.status(502).json({ error: 'Strava polyline for this route is too short.' })
      return
    }
    const gpx = pointsToGpx(detail.name?.trim() || `Strava route ${id}`, points)
    res.setHeader('Content-Type', 'application/gpx+xml; charset=utf-8')
    res.setHeader('Cache-Control', 'private, no-store')
    res.status(200).send(gpx)
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Could not download route GPX.',
    })
  }
}
