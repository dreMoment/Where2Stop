/** Phone alerts that work while the ride screen stays open (mounted / in pocket). */

const VIBRATE_PATTERN = [400, 120, 400, 120, 400]

export function vibrateOffRoute(): void {
  try {
    navigator.vibrate?.(VIBRATE_PATTERN)
  } catch {
    /* ignore */
  }
}

export function vibrateOnRoute(): void {
  try {
    navigator.vibrate?.(80)
  } catch {
    /* ignore */
  }
}

/** Short beep — needs a prior user gesture (START GPS) to unlock audio. */
export function beepOffRoute(): void {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return
    const ctx = new Ctx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'square'
    osc.frequency.value = 880
    gain.gain.value = 0.12
    osc.connect(gain)
    gain.connect(ctx.destination)
    const t = ctx.currentTime
    osc.start(t)
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35)
    osc.stop(t + 0.35)
    osc.onended = () => {
      void ctx.close()
    }
  } catch {
    /* ignore */
  }
}

export async function ensureNotifyPermission(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false
  if (Notification.permission === 'granted') return true
  if (Notification.permission === 'denied') return false
  try {
    const result = await Notification.requestPermission()
    return result === 'granted'
  } catch {
    return false
  }
}

export function notifyOffRoute(distM: number): void {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
  try {
    const meters = distM >= 1000 ? `${(distM / 1000).toFixed(1)} km` : `${Math.round(distM)} m`
    const n = new Notification('OFF ROUTE', {
      body: `You are ${meters} off the track.`,
      tag: 'race-stops-off-route',
      silent: false,
    })
    window.setTimeout(() => n.close(), 8000)
  } catch {
    /* ignore */
  }
}
