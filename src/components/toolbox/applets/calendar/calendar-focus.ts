import type { Document } from '@/types/workspace'

// "Open in calendar" from a document view: the calendar applet jumps to the
// event and opens it in its side panel. The request waits here when the
// applet is not mounted yet and is taken by the next one that mounts.

const EVENT = 'calendar:focus'
let pending: Document | null = null

export function requestCalendarFocus(doc: Document): void {
  pending = doc
  window.dispatchEvent(new CustomEvent(EVENT))
}

export function takeCalendarFocus(): Document | null {
  const doc = pending
  pending = null
  return doc
}

export function onCalendarFocus(handler: () => void): () => void {
  window.addEventListener(EVENT, handler)
  return () => window.removeEventListener(EVENT, handler)
}
