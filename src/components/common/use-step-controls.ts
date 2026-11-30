import { useEffect, useRef, useState } from 'react'

// Previous / next for picture viewers, as photo apps do it: large side arrows
// that show while the mouse moves and fade after a moment of stillness, the
// arrow keys, and a horizontal swipe on touch. Touch devices never see the
// arrows. A zoomed picture keeps every gesture for panning.

const CONTROLS_IDLE_MS = 2500
const SWIPE_MIN_PX = 50

export type Step = -1 | 1

export function useStepControls({ hasPrev, hasNext, onStep, zoomed = false, keys }: {
  hasPrev: boolean
  hasNext: boolean
  onStep: (step: Step) => void
  zoomed?: boolean
  /** Listen for ← / → on the window. */
  keys: boolean
}) {
  const [visible, setVisible] = useState(true)
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null)
  const wake = () => {
    setVisible(true)
    if (idle.current) clearTimeout(idle.current)
    idle.current = setTimeout(() => setVisible(false), CONTROLS_IDLE_MS)
  }
  useEffect(() => {
    idle.current = setTimeout(() => setVisible(false), CONTROLS_IDLE_MS)
    return () => { if (idle.current) clearTimeout(idle.current) }
  }, [])

  const stepRef = useRef(onStep)
  useEffect(() => { stepRef.current = onStep })
  useEffect(() => {
    if (!keys) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
      const target = e.target as HTMLElement | null
      if (target?.closest?.('input, textarea, select, video, [contenteditable="true"]')) return
      if (e.key === 'ArrowLeft' && hasPrev) { e.preventDefault(); stepRef.current(-1) }
      if (e.key === 'ArrowRight' && hasNext) { e.preventDefault(); stepRef.current(1) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [keys, hasPrev, hasNext])

  // A mostly horizontal flick by finger or pen, at fit scale only.
  const swipe = useRef<{ id: number; x: number; y: number } | null>(null)
  const swipeHandlers = {
    onPointerDown: (e: React.PointerEvent) => {
      swipe.current = e.pointerType === 'mouse' || zoomed || !e.isPrimary ? null : { id: e.pointerId, x: e.clientX, y: e.clientY }
    },
    onPointerUp: (e: React.PointerEvent) => {
      const start = swipe.current
      swipe.current = null
      if (!start || start.id !== e.pointerId || zoomed) return
      const dx = e.clientX - start.x
      const dy = e.clientY - start.y
      if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return
      if (dx < 0 && hasNext) onStep(1)
      if (dx > 0 && hasPrev) onStep(-1)
    },
    onPointerCancel: () => { swipe.current = null },
  }

  return { visible: visible && !zoomed, wake, swipeHandlers }
}
