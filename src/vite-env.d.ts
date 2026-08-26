/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface Window {
  fakeGps?: (lat: number, lon: number) => void
}
