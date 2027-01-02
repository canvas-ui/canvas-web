import type { CanvasEntry, CanvasEntrySpec } from './use-canvas-row'

function sameEntry(a: CanvasEntrySpec, b: CanvasEntry): boolean {
  if (a.kind === 'route' && b.kind === 'route') return a.location === b.location
  return a.kind === 'document' && b.kind === 'document' &&
    a.document.id === b.document.id && a.workspaceId === b.workspaceId
}

export function openEntry(entries: CanvasEntry[], source: string, entry: CanvasEntrySpec, mobile: boolean, nextId: () => string) {
  const at = entries.findIndex(item => item.id === source)
  const adjacent = mobile && entry.kind === 'document'
  // On phones the panel to the left is Back. Keep the path to the opener
  // intact, even when a related document links to an ancestor.
  const existing = entries.findIndex((item, index) => (!adjacent || index >= at) && sameEntry(entry, item))
  if (existing >= 0 && (!adjacent || existing === at || existing === at + 1)) {
    return { entries, focus: entries[existing].id }
  }
  const next = entries.slice()
  const target = existing >= 0 ? next.splice(existing, 1)[0] : { ...entry, id: nextId() }
  next.splice(at + 1, 0, target)
  return { entries: next, focus: target.id }
}
