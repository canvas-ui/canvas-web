// The Canvas components of the A2UI catalog: they show workspace documents and
// agent data. Names and properties follow canvas-protocol's a2ui.js, which
// servers validate surfaces against and agents learn the catalog from.
import { useMemo, type ReactNode } from 'react'
import { z } from 'zod'
import { createComponentImplementation } from '@a2ui/react'
import { DynamicValueSchema, WeightSchema } from '@a2ui/web_core/v1_0'
import { EMAIL_SCHEMA } from '@/components/renderers/types'
import type { Document } from '@/types/workspace'
import { useSurfaceCanvas } from './surface-canvas'
import { useDocumentModal } from '@/components/shell/use-document-modal'
import { getWorkspaceDocument } from '@/services/workspace'
import { useWidgetDocuments } from '../widgets/usePickedDocuments'
import { EmailRow } from '../widgets/EmailsWidget'
import { RecentDocRow } from '../widgets/RecentDocumentsWidget'

const ids = (value: unknown): number[] =>
  (Array.isArray(value) ? value : []).map(Number).filter(id => Number.isInteger(id) && id > 0)

const clampLimit = (value: unknown, fallback: number) =>
  typeof value === 'number' && value > 0 ? Math.min(Math.floor(value), 200) : fallback

const Note = ({ children, error }: { children: string; error?: boolean }) =>
  <div className={error ? 'p-1 text-xs text-destructive' : 'p-1 text-xs text-muted-foreground'}>{children}</div>

const EmailListApi = {
  name: 'EmailList',
  schema: z.object({ documentIds: DynamicValueSchema.optional(), limit: z.number().optional(), weight: WeightSchema.optional() }),
}

export const EmailList = createComponentImplementation(EmailListApi, ({ props }) => {
  const canvas = useSurfaceCanvas()
  const limit = clampLimit(props.limit, 20)
  const picked = useMemo(() => ids(props.documentIds), [props.documentIds])
  const opts = useMemo(() => ({ limit, allOf: [EMAIL_SCHEMA], sortBy: 'content', order: 'desc' as const }), [limit])
  const { documents, isLoading, error } = useWidgetDocuments(canvas, picked, opts)
  const emails = documents.filter(doc => doc.schema === EMAIL_SCHEMA).slice(0, limit)
  if (isLoading) return <Note>Loading…</Note>
  if (error) return <Note error>{error}</Note>
  if (!emails.length) return <Note>{picked.length ? 'The picked documents are not e-mails.' : 'No e-mails on this canvas.'}</Note>
  return <ul className="divide-y">{emails.map(doc => <EmailRow key={doc.id} doc={doc} workspaceId={canvas.workspaceId} />)}</ul>
})

const DocumentListApi = {
  name: 'DocumentList',
  schema: z.object({ documentIds: DynamicValueSchema.optional(), limit: z.number().optional(), weight: WeightSchema.optional() }),
}

export const DocumentList = createComponentImplementation(DocumentListApi, ({ props }) => {
  const canvas = useSurfaceCanvas()
  const limit = clampLimit(props.limit, 10)
  const picked = useMemo(() => ids(props.documentIds), [props.documentIds])
  const opts = useMemo(() => ({ limit, sortBy: 'crud:updated', order: 'desc' as const }), [limit])
  const { documents, isLoading, error } = useWidgetDocuments(canvas, picked, opts)
  if (isLoading) return <Note>Loading…</Note>
  if (error) return <Note error>{error}</Note>
  if (!documents.length) return <Note>No documents on this canvas.</Note>
  return <ul className="divide-y text-sm">{documents.slice(0, limit).map(doc => <RecentDocRow key={doc.id} doc={doc} workspaceId={canvas.workspaceId} />)}</ul>
})

interface Column { key: string; label?: string; align?: 'start' | 'end' }

const cellText = (value: unknown): string =>
  value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)

/** A table row that opens the document whose id it holds; the row only has the id, so it loads the document on tap. */
function DocumentRow({ id, workspaceId, children }: { id: number; workspaceId: string; children: ReactNode }) {
  const { open } = useDocumentModal()
  const activate = () => {
    getWorkspaceDocument(workspaceId, id)
      .then((document) => { if (document) open(document as Document, workspaceId) })
      .catch(() => { /* a row may name a document the canvas cannot read */ })
  }
  return (
    <tr
      role="button"
      tabIndex={0}
      title="Open document"
      onClick={activate}
      onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate() } }}
      className="canvas-no-drag cursor-pointer hover:bg-accent/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </tr>
  )
}

const DataTableApi = {
  name: 'DataTable',
  schema: z.object({
    columns: z.array(z.object({ key: z.string(), label: z.string().optional(), align: z.enum(['start', 'end']).optional() })),
    rows: DynamicValueSchema,
    documentKey: z.string().optional(),
    weight: WeightSchema.optional(),
  }),
}

export const DataTable = createComponentImplementation(DataTableApi, ({ props }) => {
  const canvas = useSurfaceCanvas()
  const columns = DataTableApi.schema.shape.columns.safeParse(props.columns).data ?? []
  const documentKey = typeof props.documentKey === 'string' ? props.documentKey : undefined
  const rows = (Array.isArray(props.rows) ? props.rows : []).filter((row): row is Record<string, unknown> => !!row && typeof row === 'object')
  if (!rows.length) return <Note>No rows.</Note>
  const align = (column: Column) => (column.align === 'end' ? 'text-right' : 'text-left')
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-xs text-muted-foreground">
            {columns.map(column => <th key={column.key} scope="col" className={`px-2 py-1.5 font-medium ${align(column)}`}>{column.label ?? column.key}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((row, index) => {
            const cells = columns.map(column => <td key={column.key} className={`px-2 py-1.5 ${align(column)}`}>{cellText(row[column.key])}</td>)
            const documentId = documentKey ? Number(row[documentKey]) : NaN
            return Number.isInteger(documentId) && documentId > 0 && canvas.interactive !== false
              ? <DocumentRow key={index} id={documentId} workspaceId={canvas.workspaceId}>{cells}</DocumentRow>
              : <tr key={index}>{cells}</tr>
          })}
        </tbody>
      </table>
    </div>
  )
})
