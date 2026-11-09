import { useCallback, useEffect, useRef } from 'react'

type OverlayState = { overlayDepth?: number } & Record<string, unknown>

function currentDepth(): number {
  const state = window.history.state as OverlayState | null
  return typeof state?.overlayDepth === 'number' ? state.overlayDepth : 0
}

/**
 * Lets the phone's Back gesture close a full-screen overlay. Opening pushes a
 * history entry; Back (or the returned `close`) pops it and calls `onClose`.
 * Stacked overlays each close in turn.
 */
export function useBackToClose(onClose: () => void): () => void {
  const onCloseRef = useRef(onClose)
  const depthRef = useRef(0)
  const closedRef = useRef(false)
  /** Deferred history.back() from an unmount; cancelled if React remounts (StrictMode). */
  const pendingBackRef = useRef<number | null>(null)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    let depth: number
    if (pendingBackRef.current != null) {
      // Remounted straight after an unmount: keep the entry we already pushed.
      window.clearTimeout(pendingBackRef.current)
      pendingBackRef.current = null
      depth = depthRef.current
    } else {
      depth = currentDepth() + 1
      const base = (window.history.state as OverlayState | null) ?? {}
      window.history.pushState({ ...base, overlayDepth: depth }, '')
    }
    depthRef.current = depth
    closedRef.current = false

    const onPop = () => {
      if (closedRef.current) return
      if (currentDepth() < depth) {
        closedRef.current = true
        onCloseRef.current()
      }
    }
    window.addEventListener('popstate', onPop)
    return () => {
      window.removeEventListener('popstate', onPop)
      // Closed by the app (not by Back): drop our history entry too.
      if (!closedRef.current && currentDepth() >= depth) {
        pendingBackRef.current = window.setTimeout(() => {
          pendingBackRef.current = null
          if (currentDepth() >= depth) {
            closedRef.current = true
            window.history.back()
          }
        }, 0)
      }
    }
  }, [])

  return useCallback(() => {
    if (closedRef.current) return
    if (currentDepth() >= depthRef.current) window.history.back()
    else {
      closedRef.current = true
      onCloseRef.current()
    }
  }, [])
}
