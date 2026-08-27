/**
 * Local Strava API for `npm run dev:strava`.
 * Uses the same handlers as Vercel `/api` so OAuth + GPX work on localhost
 * (Strava allows localhost redirect URIs).
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import path from 'node:path'

const require = createRequire(import.meta.url)
const port = Number(process.env.STRAVA_DEV_API_PORT || 4741)

type Handler = (req: any, res: any) => void | Promise<void>

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  const payload = typeof body === 'string' ? body : JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': typeof body === 'string' ? 'application/gpx+xml; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'private, no-store',
    ...headers,
  })
  res.end(payload)
}

function adapt(
  handler: Handler,
): (req: IncomingMessage, res: ServerResponse, params?: Record<string, string>) => Promise<void> {
  return async (req, res, params = {}) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
    const query: Record<string, string | string[]> = { ...params }
    url.searchParams.forEach((value, key) => {
      query[key] = value
    })

    const cookies: string[] = []
    const vercelRes = {
      statusCode: 200,
      status(code: number) {
        this.statusCode = code
        return this
      },
      setHeader(name: string, value: string | number | string[]) {
        if (name.toLowerCase() === 'set-cookie') {
          const list = Array.isArray(value) ? value.map(String) : [String(value)]
          cookies.push(...list)
          return this
        }
        res.setHeader(name, value)
        return this
      },
      getHeader(name: string) {
        if (name.toLowerCase() === 'set-cookie') return cookies.length ? cookies : undefined
        return res.getHeader(name)
      },
      json(body: unknown) {
        if (cookies.length) res.setHeader('Set-Cookie', cookies)
        send(res, this.statusCode, body)
      },
      send(body: unknown) {
        if (cookies.length) res.setHeader('Set-Cookie', cookies)
        if (typeof body === 'string') {
          if (!res.getHeader('Content-Type')) {
            res.setHeader('Content-Type', 'text/plain; charset=utf-8')
          }
          res.statusCode = this.statusCode
          res.end(body)
          return
        }
        send(res, this.statusCode, body)
      },
      writeHead(code: number, headers?: Record<string, string>) {
        this.statusCode = code
        if (headers) {
          for (const [k, v] of Object.entries(headers)) {
            if (k.toLowerCase() === 'set-cookie') cookies.push(v)
            else res.setHeader(k, v)
          }
        }
        if (cookies.length) res.setHeader('Set-Cookie', cookies)
        res.writeHead(code)
      },
      end(chunk?: unknown) {
        if (cookies.length) res.setHeader('Set-Cookie', cookies)
        res.statusCode = this.statusCode
        res.end(chunk as any)
      },
    }

    const vercelReq = {
      method: req.method,
      headers: req.headers,
      query,
      url: req.url,
    }

    await handler(vercelReq, vercelRes)
  }
}

async function loadHandler(rel: string): Promise<Handler> {
  // Compile-on-the-fly via tsx register if available; else dynamic import of .ts through tsx
  const abs = path.resolve(process.cwd(), rel)
  const mod = await import(pathToFileURL(abs).href)
  return (mod.default || mod) as Handler
}

async function main() {
  if (!process.env.STRAVA_CLIENT_ID || !process.env.STRAVA_CLIENT_SECRET) {
    console.error('Missing STRAVA_CLIENT_ID / STRAVA_CLIENT_SECRET in the environment.')
    process.exit(1)
  }

  // Prefer tsx for TypeScript API modules
  try {
    require('tsx/cjs/api').register()
  } catch {
    console.warn('tsx not found via require; attempting direct import (may fail for .ts)')
  }

  const routes: Array<{ match: RegExp; methods: string[]; handle: ReturnType<typeof adapt> }> = []

  const add = async (pattern: string, file: string, methods: string[]) => {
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

  createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)
      const pathname = url.pathname
      for (const route of routes) {
        const m = pathname.match(route.match)
        if (!m) continue
        if (!route.methods.includes(req.method || 'GET')) {
          send(res, 405, { error: 'Method not allowed' })
          return
        }
        const params: Record<string, string> = {}
        if (m[1]) params.id = m[1]
        await route.handle(req, res, params)
        return
      }
      send(res, 404, { error: `No route for ${pathname}` })
    } catch (err) {
      console.error(err)
      send(res, 500, { error: err instanceof Error ? err.message : 'Server error' })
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
