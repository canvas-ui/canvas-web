import { useMemo } from 'react'
import { DEFAULT_WORKSPACE_TREE_NAME } from '@/services/workspace'
import { firstOccurrence, type Occurrence } from '@/lib/calendar/occurrences'
import type { Document } from '@/types/workspace'
import type { AddTarget } from '../../add/useAddTarget'
import { EventPanel } from './EventPanel'
import { readPrefs } from './calendar-prefs'
import { useWorkspaceCalendars } from './use-calendar-docs'

// The calendar's event editor hosted by the document card's Edit action, so
// an event is edited the same way wherever it is opened.
export function EventDocumentEditor({ document, workspaceId, onClose }: {
  document: Document
  workspaceId: string
  onClose: (saved: boolean) => void
}) {
  const calendars = useWorkspaceCalendars(workspaceId)
  const occurrence = useMemo<Occurrence>(() => firstOccurrence(document) ?? {
    key: `${document.id}@none`, doc: document, kind: 'event', title: String(document.data?.title ?? ''),
    start: new Date(), end: new Date(), allDay: false, calendar: '', recurring: false, unsupportedRule: false, done: false,
  }, [document])
  // Only an existing document is edited here; the target is never written to.
  const target = useMemo<AddTarget>(() => ({ mode: 'workspace', workspaceName: workspaceId, path: '/', treeName: DEFAULT_WORKSPACE_TREE_NAME, treeType: 'directory' }), [workspaceId])
  return (
    <div className="h-full min-h-0 overflow-hidden rounded-lg border bg-card">
      <EventPanel
        subject={{ kind: 'occurrence', occurrence }}
        target={target}
        workspaceName={workspaceId}
        calendars={calendars}
        defaultCalendar={readPrefs(workspaceId).defaultCalendar}
        onClose={() => onClose(false)}
        onSaved={() => onClose(true)}
      />
    </div>
  )
}
