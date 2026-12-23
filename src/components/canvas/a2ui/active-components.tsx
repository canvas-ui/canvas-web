import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createComponentImplementation } from '@a2ui/react'
import { DynamicStringSchema, DynamicValueSchema, WeightSchema } from '@a2ui/web_core/v1_0'
import { z } from 'zod'
import { LazySketchEditor } from '@/components/editors/sketch-lazy'
import { DRAWING_SCHEMA } from '@/components/renderers/types'
import { MessageComposer } from '@/components/common/MessageComposer'
import { decidePendingActions, getPendingAction, type PendingAction } from '@/services/hooks'
import { pendingActionsForReview } from '@/lib/pending-action-destination'
import { MediaPlayerWidget } from '../widgets/MediaPlayerWidget'
import { pickedIds, useWidgetDocuments } from '../widgets/usePickedDocuments'
import { ImageLightbox, ImageThumb } from '../widgets/image-grid'
import { useSurfaceCanvas } from './surface-canvas'

const weight = WeightSchema.optional()
const documentId = z.number().int().positive()
const playlist = z.array(documentId).max(200)

export const MediaPlayer = createComponentImplementation(
  {
    name: 'MediaPlayer',
    schema: z.object({
      documentIds: DynamicValueSchema.optional(),
      documentId: documentId.optional(),
      autoplay: z.boolean().optional(),
      weight,
    }),
  },
  ({ props }) => {
    const canvas = useSurfaceCanvas()
    if (
      props.documentIds !== undefined &&
      (!playlist.safeParse(props.documentIds).success || !pickedIds(props).length)
    )
      return <p>No tracks selected.</p>
    return (
      <div className="min-w-0 max-h-80 overflow-auto">
        <MediaPlayerWidget canvas={canvas} config={props} />
      </div>
    )
  },
)

export const ImageGallery = createComponentImplementation(
  {
    name: 'ImageGallery',
    schema: z.object({ documentIds: DynamicValueSchema, weight }),
  },
  ({ props }) => {
    const ids = playlist.safeParse(props.documentIds).data ?? []
    return ids.length ? <Gallery ids={ids} /> : <p>No images selected.</p>
  },
)

function Gallery({ ids }: { ids: number[] }) {
  const canvas = useSurfaceCanvas()
  const { documents, error, isLoading } = useWidgetDocuments(canvas, ids, {
    limit: 200,
    allOf: ['data/mime/image'],
  })
  const [index, select] = useState<number | null>(null)
  if (error || isLoading) return <p>{error ?? 'Loading images…'}</p>
  return (
    <div className="grid grid-cols-2 gap-2">
      {documents.map((doc, i) => (
        <ImageThumb key={doc.id} doc={doc} workspaceId={canvas.workspaceId} onClick={() => select(i)} />
      ))}
      {index !== null && documents[index] && (
        <ImageLightbox
          workspaceId={canvas.workspaceId}
          docs={documents}
          index={index}
          onClose={() => select(null)}
          onNavigate={select}
        />
      )}
    </div>
  )
}

export const EmailReply = createComponentImplementation(
  {
    name: 'EmailReply',
    schema: z.object({ documentId, text: DynamicStringSchema, weight }),
  },
  ({ props }) => {
    const canvas = useSurfaceCanvas()
    if (!canvas.interactive) return <p>Sign in to reply.</p>
    if (
      !documentId.safeParse(props.documentId).success ||
      typeof props.text !== 'string' ||
      props.text.length > 32000
    )
      return <p>Choose an email and supply up to 32,000 characters.</p>
    return (
      <Reply key={canvas.workspaceId + ':' + props.documentId} id={Number(props.documentId)} text={props.text} />
    )
  },
)

function Reply({ id, text }: { id: number; text: string }) {
  const { workspaceId } = useSurfaceCanvas()
  const [sent, setSent] = useState(false)
  if (sent) return <p role="status">Reply sent.</p>
  return (
    <MessageComposer
      workspaceId={workspaceId}
      embedded
      replyToDocumentId={id}
      preparedReply={text}
      onClose={() => setSent(true)}
    />
  )
}

export const Approval = createComponentImplementation(
  {
    name: 'Approval',
    schema: z.object({ actionId: DynamicStringSchema, weight }),
  },
  ({ props }) => {
    const { workspaceId, interactive } = useSurfaceCanvas()
    if (!interactive) return <p>Sign in to review this request.</p>
    if (typeof props.actionId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(props.actionId))
      return <p>Invalid action id.</p>
    return <Decision key={workspaceId + ':' + props.actionId} workspace={workspaceId} id={props.actionId} />
  },
)

function Decision({ workspace, id }: { workspace: string; id: string }) {
  const [record, setRecord] = useState<PendingAction>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [revision, refresh] = useState(0)
  const [failure, setFailure] = useState('')
  const submitting = useRef(false)
  useEffect(() => {
    let active = true
    if (busy) return
    const load = async () => {
      try {
        const action = await getPendingAction(workspace, id)
        if (active && !submitting.current) {
          setRecord(action)
          setError('')
        }
      } catch (e) {
        if (active) setError(String(e))
      }
    }
    void load()
    window.addEventListener('focus', load)
    const timer = setInterval(() => {
      if (!document.hidden) void load()
    }, 30000)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener('focus', load)
    }
  }, [workspace, id, revision, busy])

  async function decide(approve: boolean) {
    if (submitting.current || record?.status !== 'pending') return
    submitting.current = true
    setBusy(true)
    setFailure('')
    try {
      const { results } = await decidePendingActions(workspace, approve ? { approve: [id] } : { decline: [id] })
      const outcome = results.find((item) => item.actionId === id)
      if (!outcome || outcome.status === 'error') throw Error(outcome?.error || 'No decision returned')
      setRecord({ ...record, status: outcome.status as PendingAction['status'] })
    } catch (e) {
      setFailure(String(e))
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  return (
    <section className="space-y-2 rounded-lg border p-3">
      {record && (
        <>
          <strong>{record.title}</strong>
          {record.summary && <p className="whitespace-pre-wrap break-words">{record.summary}</p>}
          {record.actions.length ? (
            <pre className="whitespace-pre-wrap break-all text-xs">
              {JSON.stringify(pendingActionsForReview(record, {}), null, 2)}
            </pre>
          ) : (
            <p className="text-xs text-muted-foreground">Records your answer only.</p>
          )}
          {record.status === 'pending' && !error ? (
            <div className="flex gap-3">
              <button
                type="button"
                className="min-h-12 flex-1 rounded-md bg-primary text-primary-foreground"
                disabled={busy}
                onClick={() => void decide(true)}
              >
                Approve
              </button>
              <button
                type="button"
                className="min-h-12 flex-1 rounded-md border"
                disabled={busy}
                onClick={() => void decide(false)}
              >
                Reject
              </button>
            </div>
          ) : (
            <p role="status">{record.status}</p>
          )}
        </>
      )}
      {failure && <p role="alert">{failure}</p>}
      {error ? (
        <p role="alert">
          {error}{' '}
          <button type="button" onClick={() => refresh((n) => n + 1)}>
            Refresh
          </button>
        </p>
      ) : (
        !record && 'Loading request…'
      )}
    </section>
  )
}

const McpAppView = lazy(() => import('./McpAppView'))
export const McpApp = createComponentImplementation(
  {
    name: 'McpApp',
    schema: z.object({ documentId, input: DynamicValueSchema.optional(), weight }),
  },
  ({ props }) => {
    const { workspaceId, interactive } = useSurfaceCanvas()
    const [opened, open] = useState('')
    const id = documentId.safeParse(props.documentId)
    if (!interactive || !id.success) return <p>Choose an HTML app in a signed-in workspace.</p>
    const key = workspaceId + ':' + id.data
    if (opened !== key)
      return (
        <button type="button" className="min-h-12 rounded border px-3" onClick={() => open(key)}>
          Open sandboxed app · document {id.data}
        </button>
      )
    const input = z.record(z.unknown()).safeParse(props.input)
    return (
      <Suspense fallback="Loading app…">
        <McpAppView key={key} id={id.data} input={input.success ? input.data : {}} />
      </Suspense>
    )
  },
)

export const Drawing = createComponentImplementation(
  { name: 'Drawing', schema: z.object({ documentId, weight }) },
  ({ props }) => {
    const canvas = useSurfaceCanvas()
    const id = documentId.safeParse(props.documentId)
    if (!canvas.interactive || !id.success) return <p>Choose a drawing in a signed-in workspace.</p>
    return <DrawingTile key={canvas.workspaceId + ':' + id.data} id={id.data} />
  },
)

function DrawingTile({ id }: { id: number }) {
  const [editing, edit] = useState(false)
  // Reload the saved scene when entering the editor and its preview when leaving.
  return <DrawingContent key={String(editing)} id={id} editing={editing} edit={edit} />
}

function DrawingContent({ id, editing, edit }: { id: number; editing: boolean; edit: (open: boolean) => void }) {
  const canvas = useSurfaceCanvas()
  const { documents, isLoading, error } = useWidgetDocuments(canvas, [id], { limit: 1 })
  const doc = documents[0]
  if (isLoading || error || doc?.schema !== DRAWING_SCHEMA) return <p>{error || (isLoading ? 'Loading…' : 'Drawing unavailable.')}</p>
  if (editing) return (
    <Suspense fallback="Loading drawing…">
      <LazySketchEditor doc={doc} workspaceName={canvas.workspaceId} onClose={() => edit(false)} onSaved={() => edit(false)} />
    </Suspense>
  )
  return <>
    <ImageThumb workspaceId={canvas.workspaceId} doc={doc} className="h-48" onClick={() => edit(true)} />
    <button type="button" className="min-h-11" onClick={() => edit(true)}>Edit drawing · {String(doc.data?.title || id)}</button>
  </>
}
