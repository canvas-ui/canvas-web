import { DocumentIcon } from '@/components/common/DocumentIcon'
import { EmailSummary } from '@/components/common/email-summary'
import { useMemo } from 'react'
import { Mail } from 'lucide-react'
import { registerWidget } from '../widget-registry'
import type { WidgetProps } from '../widget-types'
import { getDocumentDisplayInfo } from '@/lib/document-display'
import { EMAIL_SCHEMA } from '@/components/renderers/types'
import type { Document } from '@/types/workspace'
import { useDocumentActivation } from '../useDocumentActivation'
import { pickedIds, useWidgetDocuments } from './usePickedDocuments'

export function EmailRow({ doc, workspaceId }: { doc: Document; workspaceId: string }) {
  const display = getDocumentDisplayInfo(doc)
  const { activationProps } = useDocumentActivation(doc, workspaceId)
  return (
    <li
      {...activationProps}
      title="Open e-mail"
      className="canvas-no-drag flex items-center gap-3 min-w-0 cursor-pointer rounded px-1 py-2 transition-colors hover:bg-accent/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <DocumentIcon document={doc} chip />
      <EmailSummary data={doc.data} display={display} />
    </li>
  )
}

export function EmailsWidget({ config, canvas }: WidgetProps) {
  const limit = typeof config.limit === 'number' && config.limit > 0 ? Math.min(config.limit, 200) : 20
  const ids = useMemo(() => pickedIds(config), [config])
  const opts = useMemo(() => ({ limit, allOf: [EMAIL_SCHEMA], sortBy: 'content', order: 'desc' as const }), [limit])
  const { documents, isLoading, error } = useWidgetDocuments(canvas, ids, opts)
  // A public share feeds preloaded documents and ignores the feature filter.
  const emails = documents.filter(doc => doc.schema === EMAIL_SCHEMA)

  if (isLoading) return <div className="p-1 text-xs text-muted-foreground">Loading…</div>
  if (error) return <div className="p-1 text-xs text-destructive">{error}</div>
  if (emails.length === 0) {
    return <div className="p-1 text-xs text-muted-foreground">{ids.length ? 'The picked documents are not e-mails.' : 'No e-mails on this canvas.'}</div>
  }
  return (
    <ul className="divide-y">
      {emails.map(doc => <EmailRow key={doc.id} doc={doc} workspaceId={canvas.workspaceId} />)}
    </ul>
  )
}

registerWidget({ type: 'emails', icon: Mail, component: EmailsWidget })
