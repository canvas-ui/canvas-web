import { WIDGETS, defaultWidgetConfig } from '@augmentd-labs/canvas-protocol'
import type { WidgetDef, WidgetRenderer } from './widget-types'

// Extensibility seam: a flat type -> definition map. The widget catalog of
// canvas-protocol says what each type is (title, size, config schema); a
// widget module registers how this client renders it. CanvasGrid imports
// ./widgets to pull the renderers in.
const registry = new Map<string, WidgetDef>()

export function registerWidget({ type, icon, component }: WidgetRenderer): void {
  const entry = WIDGETS[type]
  if (!entry) throw new Error(`Widget type "${type}" is not in the canvas-protocol widget catalog`)
  registry.set(type, {
    type,
    icon,
    component,
    name: entry.title,
    defaultSize: entry.size,
    mobileHeight: entry.mobileHeight,
    defaultConfig: defaultWidgetConfig(type),
  })
}

export function getWidget(type: string): WidgetDef | undefined {
  return registry.get(type)
}

export function listWidgets(): WidgetDef[] {
  return [...registry.values()]
}
