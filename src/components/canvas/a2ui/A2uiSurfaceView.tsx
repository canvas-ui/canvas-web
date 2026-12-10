// One A2UI surface, drawn from an a2ui widget's config (see surface-feed.ts).
import { useEffect, useState, useSyncExternalStore } from 'react'
import { A2uiSurface, MarkdownComponentContext, type MarkdownComponentProps } from '@a2ui/react'
import { injectBasicCatalogStyles } from '@a2ui/web_core/v1_0'
import { MarkdownView } from '@/components/common/markdown-view'
import type { WidgetCanvasContext, WidgetConfig } from '../widget-types'
import { A2uiCanvasContext } from './surface-canvas'
import { SurfaceFeed } from './surface-feed'
import './a2ui.css'

// This module loads with the first surface; the basic components' styles come with it.
injectBasicCatalogStyles()

// Text renders simple Markdown; preview mode keeps links, images and media out
// of it, as the catalog asks.
const SurfaceMarkdown = ({ markdown }: MarkdownComponentProps) => <MarkdownView content={markdown} preview />

const asObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}

export default function A2uiSurfaceView({ config, canvas }: { config: WidgetConfig; canvas: WidgetCanvasContext }) {
  const [feed] = useState(() => new SurfaceFeed())
  const { surface, error } = useSyncExternalStore(feed.subscribe, feed.snapshot)

  const components = JSON.stringify(Array.isArray(config.components) ? config.components : [])
  const data = JSON.stringify(asObject(config.dataModel))
  // Opened before the config is applied: effects run in order.
  useEffect(() => { feed.open(); return () => feed.close() }, [feed])
  useEffect(() => { feed.apply(components, data) }, [feed, components, data])

  if (error) return <div className="p-1 text-xs text-destructive">{error}</div>
  if (!surface) return <div className="p-1 text-xs text-muted-foreground">Nothing drawn yet. An agent fills this widget with canvas_widget_update.</div>
  return (
    <A2uiCanvasContext.Provider value={canvas}>
      <MarkdownComponentContext.Provider value={SurfaceMarkdown}>
        <div className="canvas-a2ui canvas-no-drag h-full min-h-0 overflow-auto">
          <A2uiSurface surface={surface} />
        </div>
      </MarkdownComponentContext.Provider>
    </A2uiCanvasContext.Provider>
  )
}
