# Where2Stop

Find water and food along your route, even with no signal.

Where2Stop is a phone app for self-supported ultra-distance races. Load your route once at home. The app finds drinking water and grocery stops along it from OpenStreetMap and saves them on your phone. On race day it shows the next stops ahead of you, with no internet needed.

**Try it:** https://where2stop.where2watt.cc

<p>
  <img src="docs/screenshot-home.png" alt="Home screen with five stages, stage 1 saved offline" width="280">
  <img src="docs/screenshot-ride.png" alt="Ride mode with the next water, the next shop and how long until shops open or close" width="280">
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

- **Water:** drinking water, water points, taps and fountains. Anything marked as not drinkable, private or for farm use only is left out. Fountains and taps that OpenStreetMap doesn't confirm are labelled "Not confirmed as drinkable".
- **Groceries:** petrol station shops, small shops, big supermarkets and bakeries. Each stop says which kind it is.
- **Backups:** shops inside a mall, and petrol stations where OpenStreetMap doesn't confirm a shop. Ride mode only suggests these as a backup.

The water list keeps the closest tap for about every km of route. A tap further off the route stays only where there is nothing closer, and a fountain that isn't confirmed as drinkable never replaces one that is. The "next water" card in ride mode still checks every confirmed tap, so it never skips a closer one.

Before a stretch of 10 km or more without confirmed drinking water, that card tells you to fill up. The warning starts up to 3 km before the last tap.

The grocery list is cut down to stops worth using. A shop is left out if a better one is nearby, needs about the same detour or less, and is open whenever the first one is. Far-off shops stay only where there is nothing closer. Petrol stations known to have no shop, butchers and greengrocers are left out.

The stop search is built for Switzerland. Routes abroad may show no stops.

Stops are at most 3 km from the route. Each stop shows how far along the route it is and an arrow pointing to it. Up means straight ahead on the route. With GPS on, the arrow points from where you are.

When OpenStreetMap has a shop's opening hours, the app shows how long until it closes or opens. Shops that are closed right now are greyed out. Shops that are definitely closed for the rest of the day are hidden. Fountains are always shown as open.

The stop search uses free public OpenStreetMap servers. If they're busy, your GPX stays saved and you can try again later.

## Strava import

**FROM STRAVA** lists your saved Strava routes, including private ones, and downloads the one you pick. After that, the route stays on your phone like an uploaded GPX.

Strava limits how many people can connect to an app. If connecting fails on the hosted version, export the GPX from Strava and upload it instead.

## Run your own copy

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
