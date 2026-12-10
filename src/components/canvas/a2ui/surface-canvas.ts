import { createContext, useContext } from 'react'
import type { WidgetCanvasContext } from '../widget-types'

/** The canvas an A2UI surface is drawn on; Canvas components read documents through it. */
export const A2uiCanvasContext = createContext<WidgetCanvasContext | null>(null)

export function useSurfaceCanvas(): WidgetCanvasContext {
  const canvas = useContext(A2uiCanvasContext)
  if (!canvas) throw new Error('A Canvas A2UI component needs A2uiCanvasContext')
  return canvas
}
