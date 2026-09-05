import type { ApiRequest, ApiResponse } from '../../lib/http.js'
import {
  mapRoute,
  parseStravaJson,
  requireSession,
  stravaConfigured,
  stravaFetch,
} from '../../lib/stravaServer.js'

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

  const session = await requireSession(req, res)
  if (!session) return

  try {
    const routes = []
    for (let page = 1; page <= 10; page += 1) {
      const apiRes = await stravaFetch(
        session.accessToken,
        `/athlete/routes?page=${page}&per_page=50`,
      )
      if (!apiRes.ok) {
        const body = (await apiRes.json().catch(() => null)) as { message?: string } | null
        throw new Error(body?.message || `Strava routes failed (${apiRes.status})`)
      }
      const text = await apiRes.text()
      const batch = parseStravaJson<unknown[]>(text)
      if (!Array.isArray(batch) || batch.length === 0) break
      for (const item of batch) {
        routes.push(mapRoute(item as Parameters<typeof mapRoute>[0]))
      }
      if (batch.length < 50) break
    }
    res.status(200).json({ routes })
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Could not load Strava routes.',
    })
  }
}
