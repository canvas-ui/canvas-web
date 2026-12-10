// Feeds one A2UI surface from an a2ui widget's config. The config is the
// surface's state (components + data model), so the feed sends the messages
// that build it: createSurface when the components change, updateDataModel
// when only the data does, which keeps what the user typed or picked in the
// components that stay. React reads it with useSyncExternalStore.
import type { ReactCatalogComponent } from '@a2ui/react'
import { MessageProcessor, type SurfaceModel } from '@a2ui/web_core'
import { A2UI_VERSION, CANVAS_A2UI_CATALOG_ID } from '@augmentd-labs/canvas-protocol'
import { canvasCatalog } from './canvas-catalog'

const SURFACE_ID = 'surface'

export interface SurfaceState {
  surface: SurfaceModel<ReactCatalogComponent> | null
  error: string | null
}

export class SurfaceFeed {
  // Event actions reach no agent yet; openUrl and other renderer functions
  // run inside the processor.
  #processor: MessageProcessor<ReactCatalogComponent> | null = null
  #state: SurfaceState = { surface: null, error: null }
  #components = '[]'
  #data = '{}'
  readonly #listeners = new Set<() => void>()

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => { this.#listeners.delete(listener) }
  }

  snapshot = () => this.#state

  /** Starts a processor; `close` ends it, and a later `open` draws the config again from scratch. */
  open() {
    this.#processor ??= new MessageProcessor<ReactCatalogComponent>([canvasCatalog])
  }

  close() {
    this.#processor?.dispose()
    this.#processor = null
    this.#components = '[]'
    this.#data = '{}'
    this.#set({ surface: null, error: null })
  }

  /** Draws the surface for this config; JSON strings so an unchanged config costs nothing. */
  apply(components: string, data: string) {
    if (!this.#processor || (components === this.#components && data === this.#data)) return
    const rebuild = components !== this.#components
    this.#components = components
    this.#data = data
    try {
      const surfaces = this.#processor.model.surfacesMap
      if (rebuild) {
        if (surfaces.has(SURFACE_ID)) this.#send({ deleteSurface: { surfaceId: SURFACE_ID } })
        const list = JSON.parse(components) as unknown[]
        if (list.length) this.#send({ createSurface: { surfaceId: SURFACE_ID, catalogId: CANVAS_A2UI_CATALOG_ID, components: list, dataModel: JSON.parse(data) } })
      } else if (surfaces.has(SURFACE_ID)) {
        this.#send({ updateDataModel: { surfaceId: SURFACE_ID, path: '/', value: JSON.parse(data) } })
      }
      this.#set({ surface: surfaces.get(SURFACE_ID) ?? null, error: null })
    } catch (err) {
      this.#set({ surface: null, error: err instanceof Error ? err.message : 'The surface could not be drawn' })
    }
  }

  #send(message: Record<string, unknown>) {
    this.#processor?.processMessages([{ version: A2UI_VERSION, ...message }] as never)
  }

  #set(state: SurfaceState) {
    if (state.surface === this.#state.surface && state.error === this.#state.error) return
    this.#state = state
    this.#listeners.forEach(listener => listener())
  }
}
