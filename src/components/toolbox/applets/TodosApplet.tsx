import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownWideNarrow, ArrowUpNarrowWide, Check, CheckCircle2, Circle, Eye, EyeOff, Loader2, Plus, Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAppletTarget, type AppletTarget } from './use-applet-target'
import { submitDocuments, describeTarget } from '../add/useAddTarget'
import { updateWorkspaceDocument } from '@/services/workspace'
import { useMirrorSaveState } from '@/lib/remote-mirror'
import { TODO_SCHEMA } from '@/components/renderers/types'
import {
  buildTodoData, isoToLocalInput, localInputToISO, todayEndOfDayLocal,
  type TodoStatus, TODO_STATUS_LABELS,
} from '../add/useTodoFields'
import { DateTimePicker } from '@/components/ui/date-time-picker'
import type { Document } from '@/types/workspace'
import type { AppletProps } from './registry'
import { GrowingTextarea, ItemActions, LinkDocOverlay } from './shared'
import { APPLET_AUTOSAVE_MS, formatCreated, useAppletDocs } from './use-applet-docs'
import { findFolded, matchesSearch } from '@/lib/search-text'

const TODO_SCHEMA_VERSION = '2.1'

// Done = anything the user no longer acts on.
const DONE_STATUSES: ReadonlySet<string> = new Set(['completed', 'cancelled'])

// One todo in the stack - the Notes item plus a status checkbox; the body is
// the todo's description. Title/description autosave like a note, the
// checkbox and the due-date picker write through immediately.
function TodoItem({
  doc,
  updateWorkspace,
  registerEl,
  registerBody,
  highlighted,
  onLinkTo,
  onDelete,
  onStatusSaved,
}: {
  doc: Document
  updateWorkspace: string | null
  registerEl: (id: number, el: HTMLDivElement | null) => void
  registerBody: (id: number, el: HTMLTextAreaElement | null) => void
  highlighted: boolean
  onLinkTo: () => void
  onDelete: () => void
  onStatusSaved: (id: number, status: TodoStatus) => void
}) {
  const [title, setTitle] = useState(String(doc.data?.title ?? ''))
  const [description, setDescription] = useState(String(doc.data?.description ?? ''))
  const [itemStatus, setItemStatus] = useState<TodoStatus>((doc.data?.status as TodoStatus) || 'pending')
  // Local-input form of data.dueDate, so the picker and the doc never disagree
  // about the timezone (ISO in storage, wall clock in the control).
  const [due, setDue] = useState<string>(isoToLocalInput(doc.data?.dueDate as string | undefined))
  const [saveState, setSaveState] = useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle')
  // A connector-synced task saves via its source, which is slow enough that a
  // bare spinner reads as a stall — name the source it is waiting on.
  const { replicating, label: replicatingLabel } = useMirrorSaveState(doc)
  const baseline = useRef({ title: String(doc.data?.title ?? ''), description: String(doc.data?.description ?? '') })
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saveSeq = useRef(0)

  // Resolves true when the write landed. The checkbox is optimistic, so it
  // needs the answer: a task synced from a connector is written to its source
  // first and the source can refuse (revoked token, missing scope), and a tick
  // left standing over a failed write is a lie about what the source holds.
  const persist = useCallback(async (next: { title: string; description: string; status: TodoStatus; due: string }): Promise<boolean> => {
    if (!updateWorkspace) return false
    // A todo without a title fails schema-side; keep the last titled save.
    if (!next.title.trim()) return false
    const seq = ++saveSeq.current
    setSaveState('saving')
    try {
      const dueISO = localInputToISO(next.due)
      const data: Record<string, unknown> = {
        ...(doc.data || {}),
        title: next.title.trim(),
        ...(next.description.trim() ? { description: next.description.trim() } : { description: undefined }),
        status: next.status,
        completed: next.status === 'completed',
      }
      // `data` replaces the stored payload wholesale, so a cleared due date has
      // to be dropped from the object rather than sent as undefined.
      if (dueISO) data.dueDate = dueISO
      else delete data.dueDate
      await updateWorkspaceDocument(updateWorkspace, {
        id: doc.id,
        schema: doc.schema,
        schemaVersion: doc.schemaVersion,
        data,
        metadata: doc.metadata,
      })
      if (seq !== saveSeq.current) return true
      baseline.current = { title: next.title, description: next.description }
      setSaveState('saved')
      setTimeout(() => setSaveState((s) => (s === 'saved' ? 'idle' : s)), 1500)
      return true
    } catch {
      if (seq === saveSeq.current) setSaveState('error')
      return false
    }
  }, [doc.id, doc.schema, doc.schemaVersion, doc.data, doc.metadata, updateWorkspace])

  const scheduleSave = useCallback((nextTitle: string, nextDescription: string) => {
    if (nextTitle === baseline.current.title && nextDescription === baseline.current.description) return
    setSaveState('dirty')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => persist({ title: nextTitle, description: nextDescription, status: itemStatus, due }), APPLET_AUTOSAVE_MS)
  }, [persist, itemStatus, due])

  const flush = useCallback(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    persist({ title, description, status: itemStatus, due })
  }, [persist, title, description, itemStatus, due])

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  const toggleDone = useCallback(async () => {
    const previous = itemStatus
    const next: TodoStatus = itemStatus === 'completed' ? 'pending' : 'completed'
    setItemStatus(next)
    if (await persist({ title, description, status: next, due })) {
      onStatusSaved(doc.id, next)
    } else {
      setItemStatus(previous) // the write never landed — put the tick back
    }
  }, [itemStatus, persist, title, description, due, doc.id, onStatusSaved])

  // Due changes write through immediately (like the checkbox) — the picker is
  // a discrete commit, not typing, so there is nothing to debounce.
  const changeDue = useCallback((next: string) => {
    setDue(next)
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    persist({ title, description, status: itemStatus, due: next })
  }, [persist, title, description, itemStatus])

  const done = DONE_STATUSES.has(itemStatus)

  return (
    <div
      ref={(el) => registerEl(doc.id, el)}
      className={cn(
        'group border-t border-border/60 px-4 py-3 transition-colors',
        highlighted && 'bg-primary/5',
      )}
    >
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-[10px] uppercase tracking-wide text-muted-foreground/70">
          <span className="shrink-0">
            {formatCreated(doc.createdAt)} · #{doc.id}
            {itemStatus !== 'pending' && <span> · {TODO_STATUS_LABELS[itemStatus] ?? itemStatus}</span>}
          </span>
          <DateTimePicker
            value={due}
            onChange={changeDue}
            compact
            placeholder="No due date"
            className="w-[168px] shrink-0 normal-case tracking-normal"
          />
        </span>
        <span className="flex items-center gap-1 text-[10px] text-muted-foreground/70">
          {saveState === 'saving' && <Loader2 className="inline h-3 w-3 animate-spin" />}
          {replicating && <span className="whitespace-nowrap">{replicatingLabel}</span>}
          {saveState === 'saved' && <Check className="inline h-3 w-3 text-success" />}
          {saveState === 'dirty' && '·'}
          {saveState === 'error' && <span className="text-destructive">save failed</span>}
          <ItemActions onLinkTo={onLinkTo} onDelete={onDelete} />
        </span>
      </div>
      <div className="flex items-start gap-2">
        <button
          type="button"
          onClick={toggleDone}
          className="mt-0.5 shrink-0 text-muted-foreground transition-colors hover:text-foreground"
          aria-label={done ? 'Mark as pending' : 'Mark as completed'}
          title={done ? 'Mark as pending' : 'Mark as completed'}
        >
          {done ? <CheckCircle2 className="h-4 w-4 text-success" /> : <Circle className="h-4 w-4" />}
        </button>
        <div className="min-w-0 flex-1">
          <input
            value={title}
            onChange={(e) => { setTitle(e.target.value); scheduleSave(e.target.value, description) }}
            onBlur={flush}
            placeholder="Untitled"
            spellCheck={false}
            className={cn(
              'mb-1 w-full border-0 bg-transparent p-0 text-sm font-semibold outline-none placeholder:text-muted-foreground/50',
              done ? 'text-muted-foreground line-through' : 'text-foreground',
            )}
          />
          <GrowingTextarea
            value={description}
            onChange={(v) => { setDescription(v); scheduleSave(title, v) }}
            onBlur={flush}
            placeholder="Description…"
            innerRef={(el) => registerBody(doc.id, el)}
          />
        </div>
      </div>
    </div>
  )
}

// Inline creation - due defaults to end of today, matching every other todo
// add surface, and is editable in place on the same 15-minute grid.
function DraftTodo({ target, onCreated, onCancel }: { target: AppletTarget; onCreated: () => void; onCancel: () => void }) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [due, setDue] = useState<string>(todayEndOfDayLocal())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const create = async () => {
    if (!title.trim() || !target || saving) return
    setSaving(true)
    setError(null)
    try {
      await submitDocuments(target, [{
        schema: TODO_SCHEMA,
        schemaVersion: TODO_SCHEMA_VERSION,
        data: buildTodoData({ title, description, status: 'pending', priority: '', due }),
        metadata: { features: [] },
      }])
      onCreated()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create todo')
      setSaving(false)
    }
  }

  return (
    <div className="border-t border-border/60 bg-muted/30 px-4 py-3">
      <div className="mb-1 flex items-baseline justify-between">
        <span className="text-[10px] uppercase tracking-wide text-muted-foreground/70">New todo</span>
        <button type="button" onClick={onCancel} className="text-muted-foreground hover:text-foreground" aria-label="Discard draft">
          <X className="h-3 w-3" />
        </button>
      </div>
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="What needs doing?"
        autoFocus
        spellCheck={false}
        className="mb-1 w-full border-0 bg-transparent p-0 text-sm font-semibold text-foreground outline-none placeholder:text-muted-foreground/50"
      />
      <GrowingTextarea value={description} onChange={setDescription} placeholder="Description (optional)…" />
      <div className="mt-2">
        <DateTimePicker value={due} onChange={setDue} compact placeholder="No due date" className="w-[188px]" />
      </div>
      {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
      <div className="mt-2 flex justify-end">
        <button
          type="button"
          onClick={create}
          disabled={!title.trim() || saving}
          className="rounded-md bg-primary px-2.5 py-1 text-xs text-primary-foreground disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save todo'}
        </button>
      </div>
    </div>
  )
}

export function TodosApplet({ autoAdd = false }: AppletProps) {
  const target = useAppletTarget()
  const { docs, setDocs, loading, error, scope, reload, removeDoc } = useAppletDocs(target, TODO_SCHEMA)

  const [query, setQuery] = useState('')
  const [matchIdx, setMatchIdx] = useState(0)
  const [order, setOrder] = useState<'desc' | 'asc'>('desc')
  const [showDone, setShowDone] = useState(false)
  const [adding, setAdding] = useState(autoAdd)
  const [linkDocId, setLinkDocId] = useState<number | null>(null)

  const itemEls = useRef(new Map<number, HTMLDivElement>())
  const bodyEls = useRef(new Map<number, HTMLTextAreaElement>())
  const registerEl = useCallback((id: number, el: HTMLDivElement | null) => {
    if (el) itemEls.current.set(id, el); else itemEls.current.delete(id)
  }, [])
  const registerBody = useCallback((id: number, el: HTMLTextAreaElement | null) => {
    if (el) bodyEls.current.set(id, el); else bodyEls.current.delete(id)
  }, [])

  const handleDelete = useCallback(async (doc: Document) => {
    const label = doc.data?.title ? `"${doc.data.title}"` : `#${doc.id}`
    if (!window.confirm(`Delete todo ${label}?\n\nIt is removed from this path and moves to the workspace trash if nothing else links it.`)) return
    try { await removeDoc(doc.id) } catch { /* toast handled globally */ }
  }, [removeDoc])

  // Keep the doc list's copy of a status in sync after a checkbox write, so
  // the done filter reacts without a reload.
  const handleStatusSaved = useCallback((id: number, status: TodoStatus) => {
    setDocs(prev => prev.map(d => d.id === id
      ? { ...d, data: { ...(d.data || {}), status, completed: status === 'completed' } }
      : d))
  }, [setDocs])

  const sorted = useMemo(() => {
    const list = showDone ? [...docs] : docs.filter(d => !DONE_STATUSES.has(String(d.data?.status ?? 'pending')))
    list.sort((a, b) => {
      const d = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      return order === 'asc' ? d : -d
    })
    return list
  }, [docs, order, showDone])

  const hiddenDone = useMemo(
    () => docs.filter(d => DONE_STATUSES.has(String(d.data?.status ?? 'pending'))).length,
    [docs],
  )

  const matches = useMemo(() => {
    const q = query.trim()
    if (!q) return [] as { docId: number; offset: number; end: number }[]
    const out: { docId: number; offset: number; end: number }[] = []
    for (const doc of sorted) {
      const description = String(doc.data?.description ?? '')
      const title = String(doc.data?.title ?? '')
      const found = findFolded(description, q)
      if (found) out.push({ docId: doc.id, offset: found[0], end: found[1] })
      else if (matchesSearch(q, title)) out.push({ docId: doc.id, offset: -1, end: -1 })
    }
    return out
  }, [query, sorted])


  const currentMatch = matches.length ? matches[Math.min(matchIdx, matches.length - 1)] : null

  useEffect(() => {
    if (!currentMatch) return
    itemEls.current.get(currentMatch.docId)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [currentMatch])

  const confirmMatch = useCallback((advance: boolean) => {
    if (!matches.length) return
    const idx = advance ? (matchIdx + 1) % matches.length : matchIdx
    if (advance) setMatchIdx(idx)
    const m = matches[idx]
    const body = bodyEls.current.get(m.docId)
    if (body && m.offset >= 0) {
      body.focus()
      body.setSelectionRange(m.offset, m.end)
    }
    itemEls.current.get(m.docId)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [matches, matchIdx])

  if (!target) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
        {describeTarget(target)}
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => { setQuery(e.target.value); setMatchIdx(0) }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); confirmMatch(true) } }}
            placeholder="Search todos…"
            spellCheck={false}
            className="w-full rounded-md border border-input bg-transparent py-1 pl-7 pr-14 text-xs outline-none placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-ring"
          />
          {query.trim() && (
            <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] tabular-nums text-muted-foreground">
              {matches.length ? `${Math.min(matchIdx + 1, matches.length)}/${matches.length}` : '0/0'}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setShowDone((v) => !v)}
          className={cn(
            'rounded-md border p-1.5 transition-colors',
            showDone
              ? 'border-foreground text-foreground'
              : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground',
          )}
          title={showDone ? 'Hide done items' : `Show done items${hiddenDone ? ` (${hiddenDone})` : ''}`}
          aria-label={showDone ? 'Hide done items' : 'Show done items'}
        >
          {showDone ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => setOrder((o) => (o === 'desc' ? 'asc' : 'desc'))}
          className="rounded-md border border-border p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          title={order === 'desc' ? 'Newest first (click for oldest first)' : 'Oldest first (click for newest first)'}
          aria-label="Toggle sort order"
        >
          {order === 'desc' ? <ArrowDownWideNarrow className="h-3.5 w-3.5" /> : <ArrowUpNarrowWide className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="flex items-center gap-1 rounded-md bg-primary px-2 py-1.5 text-xs text-primary-foreground"
          title="Add a todo"
        >
          <Plus className="h-3.5 w-3.5" />
          Todo
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {adding && (
          <DraftTodo
            target={target}
            onCreated={() => { setAdding(false); reload() }}
            onCancel={() => setAdding(false)}
          />
        )}

        {loading && !docs.length && (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        )}
        {error && <p className="px-4 py-6 text-center text-sm text-destructive">{error}</p>}
        {!loading && !error && !sorted.length && !adding && (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">
            {hiddenDone
              ? `Nothing pending - ${hiddenDone} done item${hiddenDone > 1 ? 's' : ''} hidden.`
              : 'No todos here yet - add the first one.'}
          </p>
        )}

        {sorted.map((doc) => (
          <TodoItem
            key={doc.id}
            doc={doc}
            updateWorkspace={scope?.workspaceName ?? null}
            registerEl={registerEl}
            registerBody={registerBody}
            highlighted={currentMatch?.docId === doc.id}
            onLinkTo={() => setLinkDocId(doc.id)}
            onDelete={() => handleDelete(doc)}
            onStatusSaved={handleStatusSaved}
          />
        ))}
      </div>

      {linkDocId !== null && (
        <LinkDocOverlay documentId={linkDocId} workspaceName={scope?.workspaceName} onClose={() => setLinkDocId(null)} />
      )}
    </div>
  )
}
