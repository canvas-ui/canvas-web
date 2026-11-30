import { useState } from 'react'
import { nextSlot } from '@/lib/calendar/dates'
import { useToolbox } from '../use-toolbox'
import { EventPanel } from '../applets/calendar/EventPanel'
import { readPrefs, writePrefs } from '../applets/calendar/calendar-prefs'
import { useWorkspaceCalendars } from '../applets/calendar/use-calendar-docs'
import { useAddTarget } from './useAddTarget'

// New calendar event at the add target, in the calendar's own editor. The
// default calendar is the one the calendar applet uses for this target.
export function EventForm() {
  const { state, closeAdd } = useToolbox()
  const target = useAddTarget()
  const prefsKey = target?.mode === 'workspace' ? target.workspaceName : target?.mode === 'context' ? `ctx:${target.contextId}` : null
  const workspaceName = target?.mode === 'workspace' ? target.workspaceName : null
  const calendars = useWorkspaceCalendars(workspaceName ?? state.activeWorkspaceName ?? null)
  const [start] = useState(() => nextSlot())
  if (!target) return <p className="p-4 text-sm text-muted-foreground">Open a workspace path or a context to add an event.</p>
  return (
    <div className="h-full min-h-[28rem]">
      <EventPanel
        subject={{ kind: 'draft', draft: { start, allDay: false } }}
        target={target}
        workspaceName={workspaceName}
        calendars={calendars}
        defaultCalendar={readPrefs(prefsKey).defaultCalendar}
        header={false}
        relateTo={state.addRelateTo}
        onClose={closeAdd}
        onSaved={(calendar) => {
          if (calendar) writePrefs(prefsKey, { ...readPrefs(prefsKey), defaultCalendar: calendar })
          closeAdd()
        }}
      />
    </div>
  )
}
