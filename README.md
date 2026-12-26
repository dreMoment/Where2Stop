# Where2Stop

Find water and food along your route, even with no signal.

Where2Stop is a phone app for self-supported ultra-distance races. Load your route once at home. The app finds drinking water and grocery stops along it from OpenStreetMap and saves them on your phone. On race day it shows the next stops ahead of you, with no internet needed.

**Try it:** https://where2stop.where2watt.cc

<p>
  <img src="docs/screenshot-home.png" alt="Home screen with five stages, stage 1 saved offline" width="280">
  <img src="docs/screenshot-ride.png" alt="Ride mode with the next water, the next shop and how long until shops open or close" width="280">
</p>

## Your data stays on your phone

There are no accounts. Your GPX files, routes and stops stay in your browser's storage. Nobody else can see them, but they also don't sync between devices. If you clear your browser data, they're gone.

The one exception is [sending routes to a Garmin](#garmin-data-field-edge-540), which only happens when you tap **SEND**. Those routes and their stops are then kept on the Where2Stop server, readable only with the code shown on your Edge. They are deleted 60 days after you last send them, or when you tap **REMOVE FROM SERVER**.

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

When OpenStreetMap has a shop's opening hours, the app shows how long until it closes or opens. In ride mode it works out when you will get there, at 20 km/h: shops that will be closed by then are greyed out and never suggested as the next stop, unless nothing else is left. Shops that are definitely closed for the rest of that day are hidden from the short list. Public holidays are not taken into account. Fountains are always shown as open.

The stop search uses free public OpenStreetMap servers. If they're busy, your GPX stays saved and you can try again later.

## Strava import

**FROM STRAVA** lists your saved Strava routes, including private ones, and downloads the one you pick. After that, the route stays on your phone like an uploaded GPX.

Strava limits how many people can connect to an app. If connecting fails on the hosted version, export the GPX from Strava and upload it instead.

## Garmin data field (Edge 540)

`garmin/` holds a Connect IQ data field that shows the next water and grocery stop ahead on your Edge, counting the detour.

To set it up:

1. Build the field (see below) and copy `garmin/bin/Where2Stop.prg` to `GARMIN/APPS` on the Edge over USB.
2. Add the **Where2Stop** field to a data screen as a full screen. It shows a code.
3. Keep that screen open near your phone, with Garmin Connect running, until it says "send your routes".
4. In the app, open **SETTINGS → SEND ROUTES TO GARMIN**, enter the code and send. The app tells you when the routes are on your Edge. The Edge saves them, so the ride itself needs no phone or signal.

After you add or change routes, the app shows what is different and you send them again. The Edge looks for changes every 10 minutes, but only while the Where2Stop screen is open, to save battery and mobile data. Sending replaces all routes on the Edge, up to 40. If you remove the routes from the server, the ones on the Edge stay.

On the ride, load the course on the Edge as usual. Garmin does not share a course's line with data fields, so the field picks the route you are on that has the same distance left. Without a course it picks the first route that runs where you are, which can be the wrong one where routes share a road.

"Unconfirmed" means OpenStreetMap does not say the water is drinkable. The arrow shows on which side of the route a stop is.

Shops that will be closed when you get there are skipped. If all of them will be, the bar turns grey and says "CLOSED". The arrival time comes from your average speed, or 20 km/h for the first 3 km. Shops with unknown hours still show, with "HOURS UNKNOWN" in the bar ("HOURS?" on narrow fields), and public holidays are not taken into account.

The field keeps at most 120 stops of each type, preferring short detours.

### Build the field

One-time setup: `brew install --cask connectiq connectiq-sdk-manager`, then log in to the SDK Manager and download the Edge 540 under **Devices**. Create a signing key:

```bash
openssl genrsa 4096 | openssl pkcs8 -topk8 -outform DER -nocrypt \
  -out "$HOME/Library/Application Support/Garmin/ConnectIQ/developer_key.der"
```

Then run `npm run garmin:build`. The server address is in `garmin/config/live/Config.mc`. To run the tests, start the simulator and run `npm run garmin:test`.

## Run your own copy

```bash
npm install
npm run dev        # http://127.0.0.1:4731
```

GPX upload and stop search work without any setup. There are three extras:

- **Map tiles:** the map uses [Carto](https://carto.com/basemaps) tiles. Put `VITE_CARTO_API_KEY` in `.env.local`. Without it, the map shows an "API key required" watermark. The ride list works either way.
- **Strava:** create an API app at https://www.strava.com/settings/api. Set its Authorization Callback Domain to your host (`localhost` for local use). Then:

  ```bash
  cp .env.example .env.local   # fill in STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET
  npm run dev:full             # app + local Strava API
  ```

  `npx vercel dev --listen 4731` also works. For testing the UI without real Strava, set `STRAVA_UI_MOCK=1`.

- **Garmin:** connect a private [Vercel Blob](https://vercel.com/docs/vercel-blob) store to your Vercel project with `npx vercel blob create-store <name> --access private --yes`, and put your own address in `garmin/config/live/Config.mc`. Locally, `npm run dev:full` keeps sent routes in a temporary folder instead.

Before you commit, run `npm run check`. It runs the linter (warnings count as errors), the tests, the type checks and a production build.

## How it's built

| Part | Tools |
| --- | --- |
| App | Vite, React, TypeScript, with big high-contrast buttons |
| Storage | IndexedDB (`idb`): routes, stops and raw GPX |
| Map | Leaflet with Carto tiles |
| Stops | Overpass API (several public servers), falling back to the OSM map API for short routes |
| Strava | Vercel serverless functions in `/api`: OAuth with a signed cookie, route list, GPX export |
| Garmin | Connect IQ data field in Monkey C, fed by `/api/garmin` and a private Vercel Blob store |
| Offline | `vite-plugin-pwa` / Workbox. The service worker never handles `/api/*` |
| Hosting | Vercel |

Strava and Garmin types used by both the app and the server are in `shared/`. Race data cleanup is in `src/race.ts`. Tests for the route, GPX and opening-hours code are in `tests/`.
