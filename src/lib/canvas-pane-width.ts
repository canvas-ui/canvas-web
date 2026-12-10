import { useSyncExternalStore } from 'react'

// Width of the side canvas pane, per tab like the reader pane's.
const KEY = 'canvas:canvasPaneWidth'
export const CANVAS_PANE_MIN = 360
export const CANVAS_PANE_MAX = 2400
export const CANVAS_PANE_DEFAULT = 560

function read(): number {
  try {
    const value = Number(sessionStorage.getItem(KEY))
    return Number.isFinite(value) && value >= CANVAS_PANE_MIN && value <= CANVAS_PANE_MAX ? value : CANVAS_PANE_DEFAULT
  } catch { return CANVAS_PANE_DEFAULT }
}
let width = read()
const listeners = new Set<() => void>()

export function setCanvasPaneWidth(value: number | null) {
  width = value === null ? CANVAS_PANE_DEFAULT : Math.round(Math.max(CANVAS_PANE_MIN, Math.min(CANVAS_PANE_MAX, value)))
  try { sessionStorage.setItem(KEY, String(width)) } catch { /* in-memory width only */ }
  listeners.forEach(listener => listener())
}

export function useCanvasPaneWidth() {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => width, () => CANVAS_PANE_DEFAULT)
}
