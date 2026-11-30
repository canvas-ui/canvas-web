import { useSyncExternalStore } from 'react'
import type { Document } from '@/types/workspace'

// The ordered documents of the list the user is working in. A document opens
// in hosts that live outside that list (the modal, the reading pane, the
// shell's side card), so viewers that step through siblings (the image
// lightbox) read the list from here. The list publishes it when its
// documents change and whenever it is interacted with, so with several lists
// on screen the one last touched wins.

interface DocumentSequence {
  workspaceId: string
  documents: Document[]
}

let current: DocumentSequence | null = null
const listeners = new Set<() => void>()

export function publishDocumentSequence(workspaceId: string | undefined, documents: Document[]): void {
  if (!workspaceId) return
  if (current?.workspaceId === workspaceId && current.documents === documents) return
  current = { workspaceId, documents }
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useDocumentSequence(): DocumentSequence | null {
  return useSyncExternalStore(subscribe, () => current, () => null)
}

/** The documents to step through from `doc`: its list's matches, or just itself. */
export function sequenceAround<T extends Document>(sequence: DocumentSequence | null, workspaceId: string, doc: T, include: (d: Document) => boolean): { docs: Document[]; index: number } {
  const docs = sequence?.workspaceId === workspaceId ? sequence.documents.filter(include) : []
  const index = docs.findIndex(d => d.id === doc.id)
  return index >= 0 ? { docs, index } : { docs: [doc], index: 0 }
}
