import { useLayoutEffect, useRef, type RefObject } from 'react'
import { useMenu } from '@/components/shell/use-menu'
import { useIsMobile } from './use-mobile'

const order = { rail: 0, list: 1, detail: 2, content: 3 }

/** Menu state can change before the router commits. Use the visible levels for
 * direction, consulting browser history only for navigation at the same level. */
export function useMobileViewSlide(ref: RefObject<HTMLElement | null>, view: 'list' | 'detail' | 'content', viewKey: string) {
  const mobile = useIsMobile()
  const { state } = useMenu()
  const level = state.m1Open ? (state.m2Open ? 'detail' : 'list') : state.m0Open ? 'rail' : 'content'
  const previous = useRef<{ level: keyof typeof order; viewKey: string; index: number } | null>(null)

  useLayoutEffect(() => {
    const index = window.history.state?.idx ?? 0
    const last = previous.current
    previous.current = { level, viewKey, index }
    const element = ref.current
    if (!mobile || !element || !last || level !== view) return
    if (last.level === level && last.viewKey === viewKey) return
    // The rail floats over the current content without moving it.
    if (last.level === 'rail' && level === 'content' && last.viewKey === viewKey) return
    const backwards = level === last.level ? index < last.index : order[level] < order[last.level]
    const animation = backwards ? 'animate-enter-left' : 'animate-enter-right'
    element.classList.add(animation)
    const finish = (event: AnimationEvent) => {
      if (event.target === element) element.classList.remove(animation)
    }
    element.addEventListener('animationend', finish)
    return () => {
      element.removeEventListener('animationend', finish)
      element.classList.remove(animation)
    }
  }, [mobile, level, view, viewKey, ref])
}
