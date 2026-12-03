import { useCallback, useEffect, useRef, useState } from 'react'
import { RefreshCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useToast } from '@/components/ui/use-toast'
import { DocLink } from '@/components/workspace/pending-actions-panel'
import { describeActor, describeTransaction } from '@/lib/activity'
import { listTransactions, type HookRule, type Transaction, type TransactionFilter } from '@/services/hooks'

const PAGE_SIZE = 100

const OPS: { value: string; label: string }[] = [
  { value: '', label: 'everything' },
  { value: 'insert', label: 'added' },
  { value: 'update', label: 'updated' },
  { value: 'link', label: 'filed' },
  { value: 'unlink', label: 'unfiled' },
  { value: 'move', label: 'moved' },
  { value: 'delete', label: 'deleted' },
  { value: 'tree', label: 'tree changes' },
]

const WRITERS: { value: string; label: string }[] = [
  { value: '', label: 'anyone' },
  { value: 'user:', label: 'users' },
  { value: 'agent:', label: 'agents' },
  { value: 'rule', label: 'rules' },
  { value: 'hook', label: 'hooks' },
  { value: 'system', label: 'sync' },
]

// One log line: five columns on a wide panel, stacked on a narrow one.
const ROW = 'grid grid-cols-1 gap-x-3 gap-y-0.5 px-3 py-2 @2xl:grid-cols-[9.5rem_8.5rem_minmax(0,1.2fr)_minmax(0,1.6fr)_minmax(7rem,0.9fr)]'

const OP_STYLES: Record<string, string> = {
  insert: 'text-success dark:text-success',
  delete: 'text-destructive',
  unlink: 'text-warning dark:text-warning',
}

const SELECT_CLASS = 'h-8 rounded-md border bg-background px-1.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring'

interface Filters {
  op: string
  by: string
  schema: string
  path: string
  q: string
  /** Local calendar days (yyyy-mm-dd), both inclusive. */
  from: string
  to: string
  documentId: number | null
}

const NO_FILTERS: Filters = { op: '', by: '', schema: '', path: '', q: '', from: '', to: '', documentId: null }

/** Start of a local calendar day as an ISO time, `offsetDays` later. */
function dayStart(day: string, offsetDays = 0): string | undefined {
  const [year, month, date] = day.split('-').map(Number)
  const start = new Date(year, month - 1, date + offsetDays)
  return Number.isNaN(start.getTime()) ? undefined : start.toISOString()
}

function toQuery(filters: Filters): TransactionFilter {
  return {
    since: filters.from ? dayStart(filters.from) : undefined,
    until: filters.to ? dayStart(filters.to, 1) : undefined,
    op: filters.op, by: filters.by, schema: filters.schema.trim(), path: filters.path.trim(), q: filters.q.trim(),
    documentId: filters.documentId ?? undefined,
  }
}

/**
 * The workspace transaction log: what was added, changed, filed, unfiled and
 * deleted, by whom and where, newest first.
 */
export function TransactionLogPanel({ workspaceId, rules, onShowRuns }: {
  workspaceId: string
  /** The workspace's rules by id, to name the rule behind an automated change. */
  rules: Map<string, HookRule>
  /** Open the runs an event started (the `causedBy` of an automated entry). */
  onShowRuns?: (eventId: string) => void
}) {
  const { showToast } = useToast()
  const [filters, setFilters] = useState<Filters>(NO_FILTERS)
  // Text filters apply on Enter or blur; the draft holds what is being typed.
  const [draft, setDraft] = useState({ schema: '', path: '', q: '' })
  const [entries, setEntries] = useState<Transaction[]>([])
  const [nextBefore, setNextBefore] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [reloads, setReloads] = useState(0)
  const requestSeq = useRef(0)

  useEffect(() => {
    const seq = ++requestSeq.current
    listTransactions(workspaceId, { ...toQuery(filters), limit: PAGE_SIZE })
      .then((page) => {
        if (seq !== requestSeq.current) return
        setEntries(page.entries)
        setNextBefore(page.nextBefore)
      })
      .catch((error) => {
        if (seq !== requestSeq.current) return
        setEntries([])
        setNextBefore(null)
        showToast({ title: 'Failed to load the history', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
      })
      .finally(() => { if (seq === requestSeq.current) setIsLoading(false) })
  }, [workspaceId, filters, reloads, showToast])

  const applyFilters = useCallback((patch: Partial<Filters>) => {
    setIsLoading(true)
    setFilters((current) => ({ ...current, ...patch }))
  }, [])

  const commitDraft = () => {
    if (draft.schema === filters.schema && draft.path === filters.path && draft.q === filters.q) return
    applyFilters(draft)
  }

  const reset = () => {
    setDraft({ schema: '', path: '', q: '' })
    applyFilters(NO_FILTERS)
  }

  const loadMore = async () => {
    if (!nextBefore) return
    const seq = requestSeq.current
    setIsLoadingMore(true)
    try {
      const page = await listTransactions(workspaceId, { ...toQuery(filters), limit: PAGE_SIZE, before: nextBefore })
      if (seq !== requestSeq.current) return
      setEntries((current) => [...current, ...page.entries])
      setNextBefore(page.nextBefore)
    } catch (error) {
      showToast({ title: 'Failed to load older entries', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
    } finally {
      setIsLoadingMore(false)
    }
  }

  const isFiltered = Object.entries(filters).some(([, value]) => value !== '' && value !== null)
  const onEnter = (e: React.KeyboardEvent) => { if (e.key === 'Enter') commitDraft() }

  return (
    <div className="@container space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <select className={SELECT_CLASS} value={filters.op} onChange={(e) => applyFilters({ op: e.target.value })} title="What happened">
          {OPS.map((op) => <option key={op.value} value={op.value}>{op.label}</option>)}
        </select>
        <select className={SELECT_CLASS} value={filters.by} onChange={(e) => applyFilters({ by: e.target.value })} title="Who did it">
          {WRITERS.map((writer) => <option key={writer.value} value={writer.value}>by {writer.label}</option>)}
        </select>
        <Input
          className="h-8 w-28 text-xs" placeholder="type: email, note"
          value={draft.schema} onChange={(e) => setDraft({ ...draft, schema: e.target.value })} onBlur={commitDraft} onKeyDown={onEnter}
        />
        <Input
          className="h-8 w-44 font-mono text-xs" placeholder="path: ctx:/projects"
          title="Path prefix. Qualify the tree (ctx:/projects, dir:/Archive, backends:/imap) or give a bare path to match any tree."
          value={draft.path} onChange={(e) => setDraft({ ...draft, path: e.target.value })} onBlur={commitDraft} onKeyDown={onEnter}
        />
        <Input
          className="h-8 min-w-32 flex-1 text-xs" placeholder="Search title, sender, url, path"
          value={draft.q} onChange={(e) => setDraft({ ...draft, q: e.target.value })} onBlur={commitDraft} onKeyDown={onEnter}
        />
        <label className="flex items-center gap-1 text-xs text-muted-foreground">
          from
          <input type="date" className={SELECT_CLASS} value={filters.from} max={filters.to || undefined} onChange={(e) => applyFilters({ from: e.target.value })} />
        </label>
        <label className="flex items-center gap-1 text-xs text-muted-foreground">
          to
          <input type="date" className={SELECT_CLASS} value={filters.to} min={filters.from || undefined} onChange={(e) => applyFilters({ to: e.target.value })} />
        </label>
        {filters.documentId !== null && (
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-full border bg-muted/50 px-2.5 py-1 font-mono text-xs hover:bg-muted"
            title="Showing the history of this document only. Click to clear."
            onClick={() => applyFilters({ documentId: null })}
          >
            doc {filters.documentId} <X className="h-3 w-3" />
          </button>
        )}
        {isFiltered && <Button size="sm" variant="ghost" onClick={reset}>Clear</Button>}
        <Button size="sm" variant="ghost" onClick={() => { setIsLoading(true); setReloads((n) => n + 1) }} title="Reload">
          <RefreshCw className="mr-1.5 h-4 w-4" /> Reload
        </Button>
      </div>

      <div className="border rounded-lg overflow-auto max-h-[560px]">
        {isLoading ? (
          <p className="text-sm text-muted-foreground p-3">Loading...</p>
        ) : entries.length === 0 ? (
          <p className="text-sm text-muted-foreground p-3">
            {isFiltered
              ? 'Nothing matches these filters.'
              : 'Nothing recorded yet. Every document that is added, changed, filed or deleted in this workspace shows up here, whoever did it.'}
          </p>
        ) : (
          <div role="table" className="text-xs">
            <div role="row" className={`${ROW} sticky top-0 hidden border-b bg-background font-medium text-muted-foreground @2xl:grid`}>
              {['Time', 'What', 'Document', 'Where', 'By'].map((heading) => <span key={heading} role="columnheader">{heading}</span>)}
            </div>
            {entries.map((entry, index) => {
              const { what, where } = describeTransaction(entry)
              return (
                <div role="row" key={`${entry.ts}-${index}`} className={`${ROW} border-b last:border-0 hover:bg-muted/40`}>
                  {/* On a narrow panel the row stacks, and the time goes last. */}
                  <span role="cell" className="order-last text-muted-foreground @2xl:order-none" title={entry.ts}>
                    {new Date(entry.ts).toLocaleString()}
                  </span>
                  <span role="cell" className={`text-sm font-medium @2xl:text-xs @2xl:font-normal ${OP_STYLES[entry.op] || ''}`} title={entry.op}>
                    {what}
                    {entry.recursive && <span className="ml-1 font-normal text-muted-foreground">(with sub-folders)</span>}
                  </span>
                  <div role="cell" className="min-w-0">
                    {entry.id !== undefined && (
                      <>
                        {entry.op === 'delete'
                          ? <span>{entry.title || `Document ${entry.id}`}</span>
                          : <DocLink workspaceId={workspaceId} id={entry.id}>{entry.title || `Document ${entry.id}`}</DocLink>}
                        <span className="block text-muted-foreground">
                          {entry.schema}
                          {entry.from && <> · {entry.from}</>}
                          {filters.documentId === null && (
                            <>
                              {' · '}
                              <button
                                type="button" className="hover:underline"
                                title="Show the history of this document"
                                onClick={() => applyFilters({ documentId: entry.id ?? null })}
                              >
                                history
                              </button>
                            </>
                          )}
                        </span>
                        {entry.url && <span className="block break-all text-muted-foreground">{entry.url}</span>}
                      </>
                    )}
                  </div>
                  <div role="cell" className="min-w-0 break-words">{where}</div>
                  <div role="cell" className="min-w-0 break-words text-muted-foreground @2xl:text-foreground">
                    {describeActor(entry, rules)}
                    {entry.via && <span className="block text-muted-foreground">{entry.via}</span>}
                    {entry.causedBy && onShowRuns && (
                      <button
                        type="button" className="block text-primary underline-offset-2 hover:underline"
                        title="Show what the rule or hook did in that run"
                        onClick={() => onShowRuns(entry.causedBy as string)}
                      >
                        show run
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {!isLoading && nextBefore && (
        <div className="flex justify-center">
          <Button size="sm" variant="outline" disabled={isLoadingMore} onClick={() => void loadMore()}>
            {isLoadingMore ? 'Loading...' : 'Older entries'}
          </Button>
        </div>
      )}
    </div>
  )
}
