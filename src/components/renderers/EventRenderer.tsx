import { useMemo, useState } from 'react'
import { CalendarDays, Clock, MapPin, Repeat } from 'lucide-react'
import type { RendererProps } from './types'
import { usePublicShareCode } from './public-share'
import { Button } from '@/components/ui/button'
import { MarkdownView } from '@/components/common/markdown-view'
import { useToolboxOptional } from '@/components/toolbox/use-toolbox'
import { MiniMonth } from '@/components/toolbox/applets/calendar/MiniMonth'
import { calendarColor } from '@/components/toolbox/applets/calendar/calendar-colors'
import { requestCalendarFocus } from '@/components/toolbox/applets/calendar/calendar-focus'
import { addDays, addMonths, formatTime, monthGrid, sameDay, startOfDay, startOfMonth } from '@/lib/calendar/dates'
import { firstOccurrence, groupByDay, occurrencesOf, type Occurrence } from '@/lib/calendar/occurrences'
import { describeRRule, parseRRule } from '@/lib/calendar/rrule'

const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })

// "Sat, 19 Dec 2026 – Mon, 4 Jan 2027" for all-day spans (stored ends are
// exclusive), times on the start day or both days for timed events.
function describeWhen(o: Occurrence): string {
  if (o.allDay) {
    const last = addDays(o.end, -1)
    return last > o.start ? `${dayFormat.format(o.start)} – ${dayFormat.format(last)}` : dayFormat.format(o.start)
  }
  if (o.end.getTime() <= o.start.getTime()) return `${dayFormat.format(o.start)}, ${formatTime(o.start)}`
  if (sameDay(o.start, new Date(o.end.getTime() - 1))) return `${dayFormat.format(o.start)}, ${formatTime(o.start)} – ${formatTime(o.end)}`
  return `${dayFormat.format(o.start)}, ${formatTime(o.start)} – ${dayFormat.format(o.end)}, ${formatTime(o.end)}`
}

// Calendar events (data/schema/event/calendar): what, when and where, and a
// month grid with the event's days marked. Editing goes through the view
// tab's Edit button (the calendar's own event editor); "Open in calendar"
// jumps the toolbox calendar to the event.
export function EventRenderer({ document: doc, className = '' }: RendererProps) {
  const first = useMemo(() => firstOccurrence(doc), [doc])
  const [month, setMonth] = useState(() => startOfMonth(first?.start ?? new Date()))
  const toolbox = useToolboxOptional()
  const isPublic = usePublicShareCode() != null

  const marks = useMemo(() => {
    const grid = monthGrid(month)
    return groupByDay(occurrencesOf(doc, grid[0], addDays(grid[grid.length - 1], 1)))
  }, [doc, month])

  const data = doc.data ?? {}
  const title = String(data.title ?? '') || `Event ${doc.id}`
  const calendar = typeof data.calendar === 'string' ? data.calendar.trim() : ''
  const location = typeof data.location === 'string' ? data.location.trim() : ''
  const description = typeof data.description === 'string' ? data.description.trim() : ''
  const rule = typeof data.recurrence === 'string' && data.recurrence ? parseRRule(data.recurrence) : null
  const recurrence = typeof data.recurrence === 'string' && data.recurrence ? (rule ? describeRRule(rule) : data.recurrence) : ''
  // The days the first occurrence covers, as the navigator's [start, end) span.
  const selection = first ? { start: startOfDay(first.start), end: addDays(startOfDay(new Date(Math.max(first.start.getTime(), first.end.getTime() - 1))), 1) } : null

  const openInCalendar = () => {
    if (!toolbox) return
    requestCalendarFocus(doc)
    toolbox.setView('apps')
    toolbox.openApplet('calendar')
  }

  return (
    // Container query: the side card is narrow even on a wide screen.
    <div className={`@container ${className}`}>
    <div className="flex flex-col gap-4 @xl:flex-row @xl:items-start">
      <div className="min-w-0 flex-1 space-y-3">
        <div className="flex items-start gap-2">
          <span className="mt-1.5 h-3 w-3 shrink-0 rounded-full" style={{ background: calendarColor(calendar) }} />
          <div className="min-w-0">
            <h2 className="text-lg font-semibold leading-tight">{title}</h2>
            {calendar && <p className="text-xs text-muted-foreground">{calendar}</p>}
          </div>
        </div>
        <dl className="space-y-1.5 text-sm">
          <div className="flex items-start gap-2">
            <dt className="sr-only">When</dt>
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <dd>{first ? describeWhen(first) : 'No start date'}{first?.allDay && <span className="text-muted-foreground"> · all day</span>}</dd>
          </div>
          {recurrence && (
            <div className="flex items-start gap-2">
              <dt className="sr-only">Repeats</dt>
              <Repeat className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <dd>{recurrence}</dd>
            </div>
          )}
          {location && (
            <div className="flex items-start gap-2">
              <dt className="sr-only">Location</dt>
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <dd className="break-words">{location}</dd>
            </div>
          )}
        </dl>
        {description && <MarkdownView content={description} className="text-sm" />}
        {toolbox && !isPublic && first && (
          <Button variant="outline" size="sm" onClick={openInCalendar}>
            <CalendarDays className="mr-1 h-3 w-3" /> Open in calendar
          </Button>
        )}
      </div>
      <div className="w-full max-w-72 shrink-0 rounded-lg border bg-card p-3 @xl:w-60">
        <MiniMonth
          month={month}
          selection={selection}
          marks={marks}
          onPick={day => setMonth(startOfMonth(day))}
          onPrev={() => setMonth(m => addMonths(m, -1))}
          onNext={() => setMonth(m => addMonths(m, 1))}
          onTitle={first ? () => setMonth(startOfMonth(first.start)) : undefined}
        />
      </div>
    </div>
    </div>
  )
}
