import { listRoutes, parseUpload, readPage, removeRoutes, saveRoutes } from '../lib/garminServer.js'
import { garminStore } from '../lib/garminStore.js'
import type { ApiRequest, ApiResponse } from '../lib/http.js'
import { PAIR_CODE_HEADER, parsePairCode } from '../shared/garmin.js'

/**
 * Hands routes from the app to a Garmin data field. The pairing code shown on the
 * Edge is the only key.
 *
 * PUT replaces all routes, DELETE removes them. GET lists them, and
 * GET ?r=<id>&v=<version>&p=<page> returns one page of one route.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  const store = garminStore()
  if (!store) {
    res.status(503).json({ error: 'Sending to Garmin is not set up on this server.' })
    return
  }
  const header = req.headers[PAIR_CODE_HEADER]
  const code = typeof header === 'string' ? parsePairCode(header) : null
  if (!code) {
    res.status(400).json({ error: 'That is not a valid pairing code.' })
    return
  }

  try {
    if (req.method === 'PUT') {
      const routes = parseUpload(req.body)
      if (!routes) {
        res.status(400).json({ error: 'These routes could not be read.' })
        return
      }
      res.status(200).json(await saveRoutes(store, code, routes))
    } else if (req.method === 'DELETE') {
      await removeRoutes(store, code)
      res.status(200).json({ ok: true })
    } else if (req.method === 'GET') {
      const { r, v, p } = req.query
      if (r === undefined) {
        res.status(200).json({ r: await listRoutes(store, code) })
        return
      }
      const page = await readPage(store, code, String(r), String(v), Number(p))
      if (page) res.status(200).json(page)
      else res.status(404).json({ error: 'No such route.' })
    } else {
      res.setHeader('Allow', 'GET, PUT, DELETE')
      res.status(405).json({ error: 'Method not allowed' })
    }
  } catch (error) {
    console.error('garmin', error)
    res.status(502).json({ error: 'The route storage did not respond. Try again.' })
  }
}
