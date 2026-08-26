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

Each grocery card shows how far it is (along the route + the peel-off). OSM `opening_hours` are shown; shops that are closed right now are greyed out. Fountains with no hours stay active.

## Offline PWA

- App shell is cached by a service worker.
- GPX tracks, variants, mandatory segments, and stops are in **IndexedDB**.
- OSM map tiles use Cache First after you have viewed them.
- Ride mode is a list first. Use it even if tiles never loaded.

### Install on the phone

**Android (Chrome):** menu → Install app / Add to Home screen.

**iPhone (Safari):** Share → Add to Home Screen. Open it from the icon so it runs standalone.

Use this over https (or localhost while developing). Fetch OSM data before you lose signal.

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
