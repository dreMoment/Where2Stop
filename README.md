# Race Stops

Offline phone app for a self-supported ultra. Upload GPX files for each of 4 stages, keep extra variants when a mandatory segment appears, and pull drinking water and grocery stops from OpenStreetMap. Everything lives in this browser. No account, no server, no Google API key.

## Race-day workflow

1. At home with signal, open the app and upload a GPX for each stage. Add extra variants if you already have them.
2. Open a variant and tap **FETCH WATER + GROCERY**. That queries OpenStreetMap along the track and saves the stops on the phone.
3. Open the map once on wifi so map tiles get cached for the bits you look at.
4. Install the app on the phone (Add to Home Screen).
5. During the race, if a mandatory segment GPX arrives, upload it on that stage. Variants that cover it show **MATCH**. Set the matching one active.
6. Tap **RIDE**. Start GPS. Next water is the next fountain **ahead**. Next groceries show distance ahead (plus any shop in the last 3 km). Closed shops are grey.

## What you can upload

- **Variant GPX** — a full option for that stage (A / B / C).
- **Mandatory segment GPX** — the required piece you must pass. The app checks whether each variant comes within 250 m of that segment.
- Multiple files at once.

The race is 4 stages (section 1→2, 2→3, 3→4, 4→5). Rename a stage by editing the title on its page.

## Where stops come from

Stops come from **OpenStreetMap**. The app tries the Overpass API first, then falls back to the official OSM map API for shorter tracks if Overpass is busy. Google Maps is not used (it needs a billed API key). Results are saved on the phone.

Water: `drinking_water`, `water_point`, `water_tap`, drinking fountains.
Grocery: supermarket, convenience, greengrocer, grocery, general store, bakery, butcher.

A stop is kept if it is within **3 km of the route** (you can detour that far). Ride mode only looks **ahead** on the GPX. Groceries you already passed in the **last 3 km** still count in case you want to turn back.

Each stop card shows how far it is along the route, plus an arrow pointing toward the stop relative to the route direction of travel (up = ahead on the route; left/right/back follow from there). When GPS is on, the arrow is from your position. OSM `opening_hours` are shown for shops only; shops that are closed right now are greyed out. Water fountains are always shown as available.

## Offline PWA

- App shell is cached by a service worker.
- GPX tracks, variants, mandatory segments, and stops are in **IndexedDB**.
- OSM map tiles use Cache First after you have viewed them.
- Ride mode is a list first. Use it even if tiles never loaded.

### Install on the phone

The app must be opened over **https** (PWA + GPS). Then:

**Android (Chrome):** menu → **Install app** / Add to Home screen. Open it from the icon.

**iPhone (Safari only):** Share → **Add to Home Screen**. Open it from the icon (not from a Safari tab) so GPS and offline cache work.

Then, still on wifi:

1. Upload your stage GPX files.
2. Open each variant and tap **FETCH WATER + GROCERY**.
3. Open the map once so tiles cache.
4. Tap **RIDE** → **START GPS** and allow location.

After that it keeps working with no signal. Stops live on the phone.

### Deploy to Vercel (lasting public URL)

Production is **https://race-stops.vercel.app**. Pushes to `main` deploy there via GitHub Actions (`.github/workflows/deploy-vercel.yml`).

One-time setup — add these **GitHub Actions secrets** on the repo (`Settings → Secrets and variables → Actions`):

| Secret | Where to get it |
| --- | --- |
| `VERCEL_TOKEN` | [Vercel account tokens](https://vercel.com/account/tokens) — create a token |
| `VERCEL_ORG_ID` | Vercel project **Settings → General**, or `.vercel/project.json` `orgId` after `npx vercel link` |
| `VERCEL_PROJECT_ID` | Same page, or `.vercel/project.json` `projectId` |

After the secrets exist, merge to `main` (or run the **Deploy production to Vercel** workflow by hand). Open the production URL on the phone and install as above.

Manual deploy still works:

```bash
npm install
npx vercel login
npx vercel --prod
```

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

There is a **LOAD SAMPLE STAGE 1 (PARIS)** button when the race is empty, so you can try fetch + map without your own GPX.

## How it is built

| Piece | Choice |
| --- | --- |
| UI | Vite + React + TypeScript, big high-contrast buttons |
| Storage | IndexedDB (`idb`) |
| Map | Leaflet + OSM tiles |
| Stops | Overpass (`overpass-api.de`, fallback `overpass.kumi.systems`) |
| Offline | `vite-plugin-pwa` / Workbox |
| Hosting | Static files only |

No backend. If Overpass is busy, wait and fetch again; already-saved stops stay put.
