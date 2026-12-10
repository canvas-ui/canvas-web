import { lazy, Suspense } from 'react'
import { Sparkles } from 'lucide-react'
import { registerWidget } from '../widget-registry'
import type { WidgetProps } from '../widget-types'

// The A2UI renderer and its catalog load with the first surface, not with the app.
const A2uiSurfaceView = lazy(() => import('../a2ui/A2uiSurfaceView'))

export function A2uiWidget({ config, canvas }: WidgetProps) {
  return (
    <Suspense fallback={<div className="p-1 text-xs text-muted-foreground">Loading…</div>}>
      <A2uiSurfaceView config={config} canvas={canvas} />
    </Suspense>
  )
}

registerWidget({ type: 'a2ui', icon: Sparkles, component: A2uiWidget })
