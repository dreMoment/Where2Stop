import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './index.css'
import App from './App.tsx'
import { consumeStravaCallback } from './strava'

registerSW({ immediate: true })
const stravaCallback = consumeStravaCallback()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App initialStravaCallback={stravaCallback} />
  </StrictMode>,
)
