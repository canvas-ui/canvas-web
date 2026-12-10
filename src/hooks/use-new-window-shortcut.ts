import { useEffect } from 'react'
import { matchesShortcut } from '@/components/common/action-menu/shortcuts'

// Windows this hook opens carry this name prefix; window.name survives reloads,
// so such a window keeps the shortcut even where it reports no app display mode.
const WINDOW_NAME_PREFIX = 'canvas-window-'
const APP_DISPLAY_MODES = ['standalone', 'window-controls-overlay', 'minimal-ui', 'fullscreen']

/** Running as the installed app (its own window), not in a browser tab. */
export function isAppWindow(): boolean {
  if (window.name.startsWith(WINDOW_NAME_PREFIX)) return true
  return APP_DISPLAY_MODES.some(mode => window.matchMedia(`(display-mode: ${mode})`).matches)
}

/**
 * Open the current location in another app window of the same size, offset
 * a little so it does not hide this one exactly. Popup features make Chrome
 * open an app window rather than a tab in the regular browser.
 */
export function openAppWindow(url = window.location.href): void {
  const width = window.outerWidth || 1200
  const height = window.outerHeight || 800
  const left = (window.screenX || 0) + 32
  const top = (window.screenY || 0) + 32
  window.open(url, `${WINDOW_NAME_PREFIX}${crypto.randomUUID()}`, `popup,width=${width},height=${height},left=${left},top=${top}`)
}

/**
 * Ctrl+N (Cmd+N) in the installed app opens the current location in a new app
 * window. In a browser tab the browser's own new window is left alone.
 */
export function useNewWindowShortcut(): void {
  useEffect(() => {
    if (!isAppWindow()) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || !matchesShortcut(event, 'Mod+N')) return
      event.preventDefault()
      event.stopPropagation()
      openAppWindow()
    }
    window.addEventListener('keydown', onKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true })
  }, [])
}
