import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

function json(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'private, no-store')
  res.end(JSON.stringify(body))
}

const stravaConfigured = Boolean(
  process.env.STRAVA_CLIENT_ID && process.env.STRAVA_CLIENT_SECRET,
)
const stravaUiMock = process.env.STRAVA_UI_MOCK === '1'
const stravaApiPort = process.env.STRAVA_DEV_API_PORT || '4741'

const MOCK_ROUTES = [
  {
    id: '1001',
    name: 'Alpine Ridge Loop',
    description: 'Mock Strava route for UI testing',
    distanceKm: 42.5,
    elevationGainM: 890,
    estimatedSeconds: 9000,
    isPrivate: false,
    updatedAt: '2026-08-01T12:00:00Z',
    source: 'strava' as const,
  },
  {
    id: '1002',
    name: 'Coastal Gravel',
    description: '',
    distanceKm: 68.2,
    elevationGainM: 420,
    estimatedSeconds: 12000,
    isPrivate: true,
    updatedAt: '2026-08-10T08:00:00Z',
    source: 'strava' as const,
  },
  {
    id: '1003',
    name: 'Night Stage Shortcut',
    description: 'Short connector',
    distanceKm: 12.1,
    elevationGainM: 95,
    estimatedSeconds: 2400,
    isPrivate: false,
    updatedAt: '2026-08-20T18:00:00Z',
    source: 'strava' as const,
  },
]

const MOCK_GPX = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="where2stop-mock">
  <trk><name>Mock Route</name><trkseg>
    <trkpt lat="46.5" lon="6.5"><ele>400</ele></trkpt>
    <trkpt lat="46.51" lon="6.52"><ele>420</ele></trkpt>
    <trkpt lat="46.52" lon="6.54"><ele>410</ele></trkpt>
  </trkseg></trk>
</gpx>`

/** Keep Vite from serving /api/*.ts as browser modules during `npm run dev`. */
function stravaApiDevStub(): Plugin {
  return {
    name: 'strava-api-dev-stub',
    configureServer(server) {
      if (stravaConfigured && !stravaUiMock) return

      server.middlewares.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
        const url = req.url?.split('?')[0] || ''
        if (!url.startsWith('/api/')) return next()

        if (stravaUiMock) {
          if (url === '/api/auth/session' && req.method === 'GET') {
            json(res, 200, {
              authenticated: true,
              configured: true,
              athlete: { id: 1, firstname: 'Mock', lastname: 'Athlete' },
            })
            return
          }
          if (url === '/api/auth/logout' && req.method === 'POST') {
            json(res, 200, { ok: true })
            return
          }
          if (url === '/api/routes' && req.method === 'GET') {
            // Artificial delay so the UI can show cached routes + "Updating…".
            setTimeout(() => json(res, 200, { routes: MOCK_ROUTES }), 1200)
            return
          }
          const gpxMatch = url.match(/^\/api\/routes\/(\d+)\/gpx$/)
          if (gpxMatch && req.method === 'GET') {
            res.statusCode = 200
            res.setHeader('Content-Type', 'application/gpx+xml; charset=utf-8')
            res.setHeader('Cache-Control', 'private, no-store')
            res.end(MOCK_GPX)
            return
          }
        }

        if (url === '/api/auth/session' && req.method === 'GET') {
          json(res, 200, { authenticated: false, configured: false, athlete: null })
          return
        }
        if (url === '/api/auth/logout' && req.method === 'POST') {
          json(res, 200, { ok: true })
          return
        }
        if (url === '/api/auth/strava' && req.method === 'GET') {
          json(res, 503, {
            error:
              'Strava OAuth needs STRAVA_CLIENT_ID / STRAVA_CLIENT_SECRET in the agent env, then `npm run dev:full`.',
          })
          return
        }
        if (url === '/api/routes' && req.method === 'GET') {
          json(res, 503, {
            error: 'Strava is not configured in this environment.',
          })
          return
        }
        if (/^\/api\/routes\/\d+\/gpx$/.test(url) && req.method === 'GET') {
          json(res, 503, {
            error: 'Strava is not configured on this dev server.',
          })
          return
        }

        json(res, 404, { error: `No local stub for ${url}.` })
      })
    },
  }
}

export default defineConfig({
  plugins: [
    stravaApiDevStub(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'],
      manifest: {
        name: 'Where2Stop',
        short_name: 'Where2Stop',
        description: 'Offline water and grocery planner for self-supported ultra cycling',
        theme_color: '#111111',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,gpx,json,woff2}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/([a-d]\.)?basemaps\.cartocdn\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'base-tiles',
              expiration: {
                maxEntries: 8000,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      devOptions: {
        enabled: true,
      },
    }),
  ],
  server: {
    host: '0.0.0.0',
    port: 4731,
    strictPort: true,
    allowedHosts: true,
    proxy: stravaConfigured
      ? {
          '/api': {
            target: `http://127.0.0.1:${stravaApiPort}`,
            changeOrigin: true,
            configure(proxy) {
              proxy.on('proxyReq', (proxyReq, req) => {
                const host = req.headers.host || '127.0.0.1:4731'
                proxyReq.setHeader('x-forwarded-host', host)
                proxyReq.setHeader('x-forwarded-proto', 'http')
              })
            },
          },
        }
      : undefined,
  },
  preview: {
    host: '0.0.0.0',
    port: 4731,
    strictPort: true,
  },
})
