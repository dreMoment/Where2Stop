# Where2Stop

Find water and food along your route, even with no signal.

Where2Stop is a phone app for self-supported ultra-distance races. Load your route once at home. The app finds drinking water and grocery stops along it from OpenStreetMap and saves them on your phone. On race day it shows the next stops ahead of you, with no internet needed.

**Try it:** https://where2stop.where2watt.cc

<p>
  <img src="docs/screenshot-home.png" alt="Home screen with five stages, stage 1 saved offline" width="280">
  <img src="docs/screenshot-ride.png" alt="Ride mode showing the next water and grocery stops ahead" width="280">
</p>

## Your data stays on your phone

There are no accounts. Your GPX files, routes and stops stay in your browser's storage and are never uploaded to a server. Nobody else can see them, but they also don't sync between devices. If you clear your browser data, they're gone.

## How to use it

Before the race, at home on wifi:

1. Open the app over https and install it: **iPhone (Safari):** Share → Add to Home Screen. **Android (Chrome):** menu → Install app. From now on, open it from the home screen icon.
2. Tap **SETTINGS** and pick how many stages your race has (1–20). To rename a stage, edit the title on its page.
3. For each stage, upload a GPX file, or tap **FROM STRAVA** to import a saved route. You can add several versions of a stage (A / B / C).
4. Wait for the stop search to finish on each route.
5. Open the map once. The map tiles you view are saved for offline use.

On race day:

1. Tap **RIDE**, then **START GPS**, and allow location.
2. You see the closest water and grocery stops ahead, counting the detour to reach them. The list also keeps stops from the last 3 km in case you want to turn back.
3. If you go more than 250 m off the route, the phone vibrates, beeps and shows **OFF ROUTE**. Mute it if you left on purpose.

The ride list works even if the map tiles never loaded.

## Which stops it shows

All stops come from [OpenStreetMap](https://www.openstreetmap.org). Google Maps is not used.

- **Water:** drinking water, water points, taps and drinking fountains.
- **Groceries:** supermarkets, convenience stores, greengrocers, grocery and general stores, bakeries and butchers.

A stop is included if it's within 3 km of the route. Each stop shows how far along the route it is and an arrow pointing to it. Up means straight ahead on the route. With GPS on, the arrow points from where you are.

Shops show their opening hours when OpenStreetMap has them. Shops that are closed right now are greyed out. Shops that are definitely closed for the rest of the day are hidden. Fountains are always shown as open.

The stop search uses free public OpenStreetMap servers. If they're busy, your GPX stays saved and you can try again later.

## Strava import

**FROM STRAVA** lists your saved Strava routes, including private ones, and downloads the one you pick. After that, the route stays on your phone like an uploaded GPX.

Strava limits how many people can connect to an app. If connecting fails on the hosted version, export the GPX from Strava and upload it instead.

## Run your own copy

### Locally

```bash
npm install
npm run dev        # http://127.0.0.1:4731
```

GPX upload and stop search work without any setup. You need two extras:

- **Map tiles:** the map uses [Carto](https://carto.com/basemaps) tiles. Put `VITE_CARTO_API_KEY` in `.env.local`. Without it, the map shows an "API key required" watermark. The ride list works either way.
- **Strava:** create an API app at https://www.strava.com/settings/api. Set its Authorization Callback Domain to your host (`localhost` for local use). Then:

  ```bash
  cp .env.example .env.local   # fill in STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET
  npm run dev:full             # app + local Strava API
  ```

  `npx vercel dev --listen 4731` also works. For testing the UI without real Strava, set `STRAVA_UI_MOCK=1`.

Before you commit, run `npm run check`. It runs the linter (warnings count as errors), the tests, the type checks and a production build.

### Deploy on Vercel

1. Import the repo into Vercel. It detects Vite on its own.
2. Add env vars: `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET`, `VITE_CARTO_API_KEY`, and optionally `STRAVA_SESSION_SECRET`. The session secret signs the login cookie and defaults to the client secret.
3. Deploy. The Strava redirect URL is `https://<your-host>/api/auth/strava/callback`.

The app asks Strava for `read,read_all` so private routes show up.

The hosted version deploys from `main` to `where2stop.where2watt.cc` (also `where2stop.vercel.app`; the old `race-stops.where2watt.cc` still works). It uses the where2watt Strava app (client id `122429`, callback domain `where2watt.cc`; subdomains are allowed).

## How it's built

| Part | Tools |
| --- | --- |
| App | Vite, React, TypeScript, with big high-contrast buttons |
| Storage | IndexedDB (`idb`): routes, stops and raw GPX |
| Map | Leaflet with Carto tiles |
| Stops | Overpass API (several public servers), falling back to the OSM map API for short routes |
| Strava | Vercel serverless functions in `/api`: OAuth with a signed cookie, route list, GPX export |
| Offline | `vite-plugin-pwa` / Workbox. The service worker never handles `/api/*` |
| Hosting | Vercel |

Shared Strava types are in `shared/`. Race data cleanup is in `src/race.ts`. Tests for the route, GPX and opening-hours code are in `tests/`.
