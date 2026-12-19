import { Paperclip, Star } from 'lucide-react'
import { emailSender } from '@/lib/email-sender'
import type { Document } from '@/types/workspace'
import type { getDocumentDisplayInfo } from '@/lib/document-display'

function shortDate(value: unknown) {
  if (typeof value !== 'string') return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  return date.toDateString() === now.toDateString()
    ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString([], { month: 'short', day: 'numeric', year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric' })
}

export function EmailSummary({ data, display }: { data: Document['data']; display: ReturnType<typeof getDocumentDisplayInfo> }) {
  const subject = typeof data.subject === 'string' && data.subject.trim() || display.title
  const unread = data.isRead === false
  const attached = Array.isArray(data.attachments) && data.attachments.some(a => a && (!a.isInline || !a.contentId))
  return (
    <div className="min-w-0 flex-1 space-y-0.5 text-left text-sm font-normal">
      <div className="flex items-center gap-1.5">
        {unread && <span className="size-2 shrink-0 rounded-full bg-info"><span className="sr-only">Unread</span></span>}
        <span className={`min-w-0 flex-1 truncate ${unread ? 'font-bold' : 'font-medium'}`} title={display.subtitle}>{emailSender(data.from).label}</span>
        {data.isFlagged === true && <Star aria-label="Flagged" className="size-3.5 shrink-0 fill-current text-amber-500" />}
        {attached && <Paperclip aria-label="Attachment" className="size-3.5 shrink-0 text-muted-foreground" />}
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{shortDate(data.date)}</span>
      </div>
      <div className={`truncate ${unread ? 'font-semibold' : ''}`} title={subject}>{subject}</div>
      {display.preview && <div className="truncate text-xs leading-5 text-muted-foreground">{display.preview}</div>}
    </div>
  )
}
