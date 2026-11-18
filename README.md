# Where2Stop

Offline phone app for a self-supported ultra. Upload stage GPX files (or import saved routes from Strava), keep route variants, and automatically save drinking water and grocery stops from OpenStreetMap. Tracks and stops live in this browser for offline race day.

Live: **https://where2stop.where2watt.cc**

<p>
  <img src="docs/screenshot-home.png" alt="Home screen with five stages, stage 1 saved offline" width="280">
  <img src="docs/screenshot-ride.png" alt="Ride mode showing the next water and grocery stops ahead" width="280">
</p>

## Race-day workflow

1. At home with signal, open the app and upload a GPX for each stage — or connect Strava and save a route locally. Add extra variants if you already have them.
2. When you add a GPX, the app automatically queries OpenStreetMap along the track and saves the stops on the phone.
3. Open the map once on wifi so map tiles get cached for the bits you look at.
4. Install the app on the phone (Add to Home Screen).
5. Tap **RIDE**. Start GPS. Next water and next groceries show up to **3** stops **ahead**. Upcoming also lists water and grocery stops from the **last 3 km** in case you want to turn back. Shops closed right now are grey; shops surely closed for the rest of the day drop out of the list. If you drift more than **250 m** off the GPX, the phone vibrates, beeps, and shows **OFF ROUTE** (mute if you meant to peel off).

## What you can upload

- **Variant GPX** — a full option for that stage (A / B / C).
- Multiple files at once.
- **From Strava** — on a stage page, tap **FROM STRAVA**, connect once, pick a saved route. The app downloads the GPX via Strava `export_gpx`, parses it, and stores both the track points and the raw GPX XML in IndexedDB so you can ride offline afterward.

Use **SETTINGS** on the home screen to choose between 1 and 20 stages. Rename a stage by editing the title on its page. Reducing the stage count deletes the removed stages and their saved routes after confirmation.

## Strava setup

Strava token exchange needs a small Vercel API (under `/api`). To run your own copy, create a Strava API app at https://www.strava.com/settings/api and set its Authorization Callback Domain to your host. The hosted version reuses the where2watt Strava app (client id `122429`, callback domain **`where2watt.cc`** — Strava allows subdomains, so `where2stop.where2watt.cc` works).

1. Production host: **https://where2stop.where2watt.cc** (Vercel project `where2stop`; the previous host `race-stops.where2watt.cc` is kept for now).
2. In the Vercel project, add env vars:
   - `STRAVA_CLIENT_ID`
   - `STRAVA_CLIENT_SECRET`
   - optional `STRAVA_SESSION_SECRET` (defaults to the client secret)
3. Redeploy. OAuth redirect used by the app: `https://where2stop.where2watt.cc/api/auth/strava/callback`.

Scopes requested: `read,read_all` (so private saved routes appear).

Local UI-only: `npm run dev` still works for uploads and OSM. Strava API routes need `npx vercel dev` (or a deployed preview) with those env vars.

## Where stops come from

Stops come from **OpenStreetMap**. The app tries the Overpass API first, then falls back to the official OSM map API for shorter tracks if Overpass is busy. Google Maps is not used (it needs a billed API key). Results are saved on the phone.

Water: `drinking_water`, `water_point`, `water_tap`, drinking fountains.
Grocery: supermarket, convenience, greengrocer, grocery, general store, bakery, butcher.

A stop is kept if it is within **3 km of the route** (you can detour that far). Ride mode shows up to **3** next water and grocery stops **ahead** on the GPX. Upcoming also includes water and grocery stops you already passed in the **last 3 km** in case you want to turn back.

Each stop card shows how far it is along the route, plus an arrow pointing toward the stop relative to the route direction of travel (up = ahead on the route; left/right/back follow from there). When GPS is on, the arrow is from your position. OSM `opening_hours` are shown for shops only; shops that are closed right now are greyed out. Water fountains are always shown as available.

## Offline PWA

- App shell is cached by a service worker.
- GPX tracks, variants, raw Strava GPX XML, and stops are in **IndexedDB**.
- OSM map tiles use Cache First after you have viewed them.
- Ride mode is a list first. Use it even if tiles never loaded.
- `/api/*` is never hijacked by the offline shell (needed for Strava while online).

### Install on the phone

The app must be opened over **https** (PWA + GPS). Then:

**Android (Chrome):** menu → **Install app** / Add to Home screen. Open it from the icon.

**iPhone (Safari only):** Share → **Add to Home Screen**. Open it from the icon (not from a Safari tab) so GPS and offline cache work.

Then, still on wifi:

1. Upload your stage GPX files (or import them from Strava).
2. Wait for each GPX's automatic stop fetch to finish.
3. Open the map once so tiles cache.
4. Tap **RIDE** → **START GPS** and allow location.

After that it keeps working with no signal. Stops and saved GPX live on the phone.

### Deploy to Vercel (lasting public URL)

Production is **https://where2stop.where2watt.cc** (also https://where2stop.vercel.app). Pushes to `main` deploy there automatically via the Vercel GitHub integration. The previous host **https://race-stops.where2watt.cc** is kept for now.

Attach the custom domain in Vercel → Project → Settings → Domains → `where2stop.where2watt.cc`.

Manual deploy still works if needed:

```bash
npm install
npx vercel login
npx vercel --prod
npx vercel alias set <deployment-url> where2stop.where2watt.cc
```

Remember to set the Strava env vars on the Vercel project before expecting Connect with Strava to work.

The map uses Carto basemap tiles, which need `VITE_CARTO_API_KEY` (in `.env.local` and on Vercel). Without it the map shows an "API key required" watermark; the ride list works either way.

## Run locally

```bash
npm install
npm run dev
```

App: http://127.0.0.1:4731

```bash
npm run build
npm run preview
```

Before committing changes, run the full local quality gate:

```bash
npm run check
```

This treats lint warnings as failures, runs the focused Vitest regression suite, type-checks both
the browser app and every Vercel API module, and creates the production PWA build.

For Strava locally:

```bash
cp .env.example .env.local
# fill STRAVA_CLIENT_ID / STRAVA_CLIENT_SECRET
npx vercel dev --listen 4731
```

## How it is built

| Piece | Choice |
| --- | --- |
| UI | Vite + React + TypeScript, big high-contrast buttons |
| Storage | IndexedDB (`idb`) — race data + raw GPX XML |
| Map | Leaflet + OSM tiles |
| Stops | Overpass (`overpass-api.de`, fallback `overpass.kumi.systems`) |
| Strava | Vercel serverless `/api` (OAuth cookie session + route list + `export_gpx`) |
| Offline | `vite-plugin-pwa` / Workbox |
| Hosting | Vercel (static app + API routes) |

Shared Strava response types live in `shared/`, race-data normalization is isolated in
`src/race.ts`, and pure route/GPX/hours behavior is covered under `tests/`.

If OpenStreetMap is temporarily busy, the GPX stays saved and the app shows the fetch error.
