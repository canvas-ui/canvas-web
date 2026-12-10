import { useEffect, useState } from 'react'
import { getWorkspaceDocument } from '@/services/workspace'
import type { Document } from '@/types/workspace'
import type { WidgetCanvasContext, WidgetConfig, WidgetFetchOpts } from '../widget-types'

/** `config.documentIds` as a clean id list; empty when the widget shows the canvas's own documents. */
export function pickedIds(config: WidgetConfig): number[] {
  const raw = Array.isArray(config.documentIds) ? config.documentIds : []
  return raw.map(Number).filter(id => Number.isInteger(id) && id > 0)
}

export interface WidgetDocuments {
  documents: Document[]
  isLoading: boolean
  error: string | null
}

// The documents a widget shows: the ones picked by id in its config (any
// document of the workspace, in the given order), otherwise the documents of
// the canvas matching `opts`. A public share has no document API, so picked
// ids only resolve on an authenticated canvas.
export function useWidgetDocuments(canvas: WidgetCanvasContext, ids: number[], opts: WidgetFetchOpts): WidgetDocuments {
  const [state, setState] = useState<WidgetDocuments>({ documents: [], isLoading: true, error: null })
  const idsKey = ids.join(',')
  const optsKey = JSON.stringify(opts)
  const { workspaceId, fetchDocuments, interactive } = canvas

  useEffect(() => {
    let cancelled = false
    const picked = idsKey ? idsKey.split(',').map(Number) : []
    const load = picked.length && interactive !== false
      ? Promise.allSettled(picked.map(id => getWorkspaceDocument(workspaceId, id))).then((results) => {
          const found = results.flatMap(r => (r.status === 'fulfilled' && r.value ? [r.value as Document] : []))
          if (!found.length) throw new Error(`None of the picked documents (${picked.join(', ')}) could be read`)
          return found
        })
      : fetchDocuments(JSON.parse(optsKey) as WidgetFetchOpts).then(res => res.payload || [])
    load
      .then((documents) => { if (!cancelled) setState({ documents, isLoading: false, error: null }) })
      .catch((err) => { if (!cancelled) setState({ documents: [], isLoading: false, error: err instanceof Error ? err.message : 'Failed to load documents' }) })
    return () => { cancelled = true }
  }, [workspaceId, fetchDocuments, interactive, idsKey, optsKey])

  return state
}
