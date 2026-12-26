/**
 * Local Strava API for `npm run dev:strava`.
 * Uses the same handlers as Vercel `/api` so OAuth + GPX work on localhost
 * (Strava allows localhost redirect URIs).
 * Also serves `/api/garmin`, keeping its routes in a temporary folder.
 */
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import os from 'node:os'
import path from 'node:path'
import { register } from 'tsx/esm/api'

const port = Number(process.env.STRAVA_DEV_API_PORT || 4741)

process.env.GARMIN_STORE_DIR ??= path.join(os.tmpdir(), 'where2stop-garmin')

async function jsonBody(req) {
  if (!req.headers['content-type']?.includes('application/json')) return undefined
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return undefined
  }
}

function adapt(handler) {
  return async (req, res, params = {}) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
    const query = { ...params }
    url.searchParams.forEach((value, key) => {
      query[key] = value
    })

    const cookies = []
    let headersSent = false

    const flushCookies = () => {
      if (cookies.length) res.setHeader('Set-Cookie', cookies)
    }

    const vercelRes = {
      statusCode: 200,
      status(code) {
        this.statusCode = code
        return this
      },
      setHeader(name, value) {
        if (name.toLowerCase() === 'set-cookie') {
          const list = Array.isArray(value) ? value.map(String) : [String(value)]
          cookies.push(...list)
          return this
        }
        res.setHeader(name, value)
        return this
      },
      getHeader(name) {
        if (name.toLowerCase() === 'set-cookie') return cookies.length ? cookies : undefined
        return res.getHeader(name)
      },
      json(body) {
        if (headersSent) return
        flushCookies()
        res.statusCode = this.statusCode
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.setHeader('Cache-Control', 'private, no-store')
        headersSent = true
        res.end(JSON.stringify(body))
      },
      send(body) {
        if (headersSent) return
        flushCookies()
        res.statusCode = this.statusCode
        if (typeof body === 'string') {
          if (!res.getHeader('Content-Type')) {
            res.setHeader('Content-Type', 'text/plain; charset=utf-8')
          }
          headersSent = true
          res.end(body)
          return
        }
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        headersSent = true
        res.end(JSON.stringify(body))
      },
      writeHead(code, headers) {
        if (headersSent) return this
        this.statusCode = code
        if (headers) {
          for (const [k, v] of Object.entries(headers)) {
            if (k.toLowerCase() === 'set-cookie') cookies.push(String(v))
            else res.setHeader(k, v)
          }
        }
        flushCookies()
        headersSent = true
        res.writeHead(code)
        return this
      },
      end(chunk) {
        if (!headersSent) {
          flushCookies()
          res.statusCode = this.statusCode
          headersSent = true
        }
        res.end(chunk)
      },
    }

    const vercelReq = {
      method: req.method,
      headers: req.headers,
      query,
      url: req.url,
      body: await jsonBody(req),
    }

    await handler(vercelReq, vercelRes)
  }
}

async function loadHandler(rel) {
  const abs = path.resolve(process.cwd(), rel)
  const mod = await import(pathToFileURL(abs).href)
  return mod.default || mod
}

async function main() {
  if (!process.env.STRAVA_CLIENT_ID || !process.env.STRAVA_CLIENT_SECRET) {
    console.error('Missing STRAVA_CLIENT_ID / STRAVA_CLIENT_SECRET in the environment.')
    process.exit(1)
  }

  register()

  const routes = []

  const add = async (pattern, file, methods) => {
    const handler = adapt(await loadHandler(file))
    const match = new RegExp(`^${pattern}$`)
    routes.push({ match, methods, handle: handler })
  }

  await add('/api/auth/session', 'api/auth/session.ts', ['GET'])
  await add('/api/auth/logout', 'api/auth/logout.ts', ['POST'])
  await add('/api/auth/strava', 'api/auth/strava.ts', ['GET'])
  await add('/api/auth/strava/callback', 'api/auth/strava/callback.ts', ['GET'])
  await add('/api/routes', 'api/routes/index.ts', ['GET'])
  await add('/api/routes/([^/]+)/gpx', 'api/routes/[id]/gpx.ts', ['GET'])

  await add('/api/garmin', 'api/garmin.ts', ['GET', 'PUT', 'DELETE'])

  createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
      const pathname = url.pathname
      for (const route of routes) {
        const m = pathname.match(route.match)
        if (!m) continue
        if (!route.methods.includes(req.method || 'GET')) {
          if (!res.headersSent) {
            res.writeHead(405, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ error: 'Method not allowed' }))
          }
          return
        }
        const params = {}
        if (m[1]) params.id = m[1]
        await route.handle(req, res, params)
        return
      }
      if (!res.headersSent) {
        res.writeHead(404, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: `No route for ${pathname}` }))
      }
    } catch (err) {
      console.error(err)
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Server error' }))
      }
    }
  }).listen(port, '0.0.0.0', () => {
    console.log(`Strava API listening on http://127.0.0.1:${port}`)
    console.log(`configured client_id=${process.env.STRAVA_CLIENT_ID}`)
  })
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
