import { Fragment, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Check, ChevronDown, HelpCircle, Minus, RefreshCw, RotateCcw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/segmented'
import { useToast } from '@/components/ui/use-toast'
import { cn } from '@/lib/utils'
import { describeTrigger, relativeTime, summarizeRun } from '@/lib/activity'
import { explainDocument, getRules, getRun, listRuns, replayRun, type ExplainResult, type HookRule, type HookRun } from '@/services/hooks'
import { DocLink } from '@/components/workspace/pending-actions-panel'
import { TransactionLogPanel } from '@/components/workspace/transaction-log-panel'

export type ActivityView = 'automation' | 'changes'

export interface ActivityFocus {
  view?: ActivityView
  /** Runs of one rule or hook file. */
  handler?: string
  /** Runs one event started. */
  eventId?: string
  /** Open this run's log. */
  runId?: string
}

const STATUS_ICON = { ok: Check, error: AlertTriangle, skipped: Minus }
const STATUS_TONE = { ok: 'text-success', error: 'text-destructive', skipped: 'text-muted-foreground' }

function FilterChip({ children, title, onClear }: { children: React.ReactNode; title: string; onClear: () => void }) {
  return (
    <button type="button" title={title} onClick={onClear} className="inline-flex max-w-full items-center gap-1 rounded-full border bg-muted/50 px-2.5 py-1 text-xs hover:bg-muted">
      <span className="truncate">{children}</span> <X className="h-3 w-3 shrink-0" />
    </button>
  )
}

/**
 * What automation did, newest first: one entry per run of a rule or hook, in
 * words, with the document it handled. The second view is the workspace's
 * whole change log, people and sync included.
 */
export function AutomationActivity({ workspaceId, focus }: { workspaceId: string; focus?: ActivityFocus }) {
  const { showToast } = useToast()
  const [view, setView] = useState<ActivityView>(focus?.view ?? 'automation')
  const [rules, setRules] = useState<HookRule[]>([])
  const [runs, setRuns] = useState<HookRun[] | null>(null)
  const [problemsOnly, setProblemsOnly] = useState(false)
  const [showSkipped, setShowSkipped] = useState(false)
  const [handler, setHandler] = useState<string | null>(focus?.handler ?? null)
  const [eventId, setEventId] = useState<string | null>(focus?.eventId ?? null)
  const [document, setDocument] = useState<{ id: number; title?: string } | null>(null)
  const [reloads, setReloads] = useState(0)
  const [openRun, setOpenRun] = useState<{ runId: string; run: HookRun | null; error?: string } | null>(focus?.runId ? { runId: focus.runId, run: null } : null)
  const [replaying, setReplaying] = useState<string | null>(null)
  const [explained, setExplained] = useState<ExplainResult | 'loading' | null>(null)

  // A new focus (a rule's "what it did" link, a change's "show run") replaces the filters.
  const [prevFocus, setPrevFocus] = useState(focus)
  if (focus !== prevFocus) {
    setPrevFocus(focus)
    if (focus) {
      setView(focus.view ?? 'automation')
      setHandler(focus.handler ?? null)
      setEventId(focus.eventId ?? null)
      setDocument(null)
      setRuns(null)
      if (focus.runId) setOpenRun({ runId: focus.runId, run: null })
    }
  }

  useEffect(() => {
    let cancelled = false
    getRules(workspaceId).then((list) => { if (!cancelled) setRules(list) })
    return () => { cancelled = true }
  }, [workspaceId])
  const rulesById = useMemo(() => new Map(rules.map((rule) => [rule.id, rule])), [rules])

  useEffect(() => {
    if (view !== 'automation') return
    let cancelled = false
    listRuns(workspaceId, { limit: 200, failed: problemsOnly || undefined, handler: handler ?? undefined, eventId: eventId ?? undefined, documentId: document?.id })
      .then((list) => { if (!cancelled) setRuns(list) })
      .catch(() => { if (!cancelled) { setRuns([]); showToast({ title: 'Could not load the activity', variant: 'destructive' }) } })
    return () => { cancelled = true }
  }, [workspaceId, view, problemsOnly, handler, eventId, document, reloads, showToast])

  useEffect(() => {
    if (!openRun || openRun.run || openRun.error) return
    let cancelled = false
    getRun(workspaceId, openRun.runId)
      .then((run) => { if (!cancelled) setOpenRun((current) => (current?.runId === run.runId ? { runId: run.runId, run } : current)) })
      .catch((error) => { if (!cancelled) setOpenRun((current) => (current?.runId === openRun.runId ? { ...current, error: error instanceof Error ? error.message : 'Could not load the run' } : current)) })
    return () => { cancelled = true }
  }, [workspaceId, openRun])

  const reload = () => { setRuns(null); setReloads((n) => n + 1) }
  const filter = (patch: () => void) => { setRuns(null); setExplained(null); patch() }

  const replay = async (run: HookRun) => {
    if (!confirm(`Run “${summarizeRun(run, rulesById).handler}” again on this document?`)) return
    setReplaying(run.runId)
    try {
      const result = await replayRun(workspaceId, run.runId)
      showToast({ title: result.status === 'error' ? 'Ran again and failed' : 'Ran again', variant: result.status === 'error' ? 'destructive' : undefined })
      reload()
    } catch (error) {
      showToast({ title: 'Could not run it again', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
    } finally { setReplaying(null) }
  }

  const explain = async () => {
    if (!document) return
    setExplained('loading')
    try { setExplained(await explainDocument(workspaceId, { documentId: document.id })) }
    catch (error) {
      setExplained(null)
      showToast({ title: 'Could not check the rules', description: error instanceof Error ? error.message : undefined, variant: 'destructive' })
    }
  }

  // A run skipped as a whole never reached the document: automation ignoring its own writes.
  const shown = (runs ?? []).filter((run) => showSkipped || run.status !== 'skipped' || run.runId === openRun?.runId)
  const hidden = (runs?.length ?? 0) - shown.length
  const handlerName = handler ? rulesById.get(handler)?.description || handler : null

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented<ActivityView>
          value={view} onChange={setView}
          options={[{ value: 'automation', label: 'What automation did' }, { value: 'changes', label: 'Every change' }]}
        />
        {view === 'automation' && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <label className="flex cursor-pointer items-center gap-1.5"><input type="checkbox" checked={problemsOnly} onChange={(e) => filter(() => setProblemsOnly(e.target.checked))} />Failed only</label>
            <label className="flex cursor-pointer items-center gap-1.5" title="Runs that stopped before touching the document, mostly automation ignoring its own changes."><input type="checkbox" checked={showSkipped} onChange={(e) => setShowSkipped(e.target.checked)} />Skipped too</label>
            <Button size="sm" variant="ghost" onClick={reload}><RefreshCw className="mr-1.5 h-4 w-4" />Reload</Button>
          </div>
        )}
      </div>

      {view === 'changes' && (
        <TransactionLogPanel
          workspaceId={workspaceId} rules={rulesById}
          onShowRuns={(event) => filter(() => { setHandler(null); setDocument(null); setProblemsOnly(false); setShowSkipped(true); setEventId(event); setView('automation') })}
        />
      )}

      {view === 'automation' && (
        <>
          {(handlerName || eventId || document) && (
            <div className="flex flex-wrap items-center gap-2">
              {handlerName && <FilterChip title="Showing one rule or hook. Click to show all." onClear={() => filter(() => setHandler(null))}>{handlerName}</FilterChip>}
              {document && <FilterChip title="Showing one document. Click to show all." onClear={() => filter(() => setDocument(null))}>{document.title || `Document ${document.id}`}</FilterChip>}
              {eventId && <FilterChip title="Showing what one change set off. Click to show all." onClear={() => filter(() => setEventId(null))}>one change</FilterChip>}
              {document && (
                <Button size="sm" variant="outline" disabled={explained === 'loading'} onClick={() => void explain()}>
                  <HelpCircle className="mr-1.5 h-4 w-4" />Which rules match this document?
                </Button>
              )}
            </div>
          )}

          {explained && explained !== 'loading' && <Explanation result={explained} onClose={() => setExplained(null)} />}

          <div className="overflow-hidden rounded-xl border">
            {runs === null ? (
              <p className="p-4 text-sm text-muted-foreground">Loading…</p>
            ) : shown.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">
                {eventId ? 'Nothing that change set off is in the log any more. It keeps the most recent runs.'
                  : problemsOnly ? 'No failures.'
                    : handler || document ? 'Nothing recorded for this yet.'
                      : 'Nothing has run yet. Every time a placement, a rule or a hook acts on a document, it shows up here.'}
                {hidden > 0 && ` ${hidden} skipped ${hidden === 1 ? 'run is' : 'runs are'} hidden.`}
              </p>
            ) : (
              <ul className="divide-y">
                {shown.map((run) => {
                  const summary = summarizeRun(run, rulesById)
                  const trigger = describeTrigger(run)
                  const open = openRun?.runId === run.runId
                  const documents = run.documents ?? (run.docIds || []).map((id) => ({ id, title: undefined }))
                  return (
                    <Fragment key={run.runId}>
                      <li className={cn('flex flex-col gap-2 p-3 @2xl:flex-row @2xl:items-start @2xl:gap-4', run.status === 'error' && 'bg-destructive/5')}>
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="flex flex-wrap items-baseline gap-x-2 text-sm font-medium">
                            {documents.length === 0 && <span className="text-muted-foreground">No document</span>}
                            {documents.slice(0, 3).map((doc) => (
                              <span key={doc.id} className="inline-flex min-w-0 max-w-full items-baseline gap-1">
                                <DocLink workspaceId={workspaceId} id={doc.id}><span className="break-all">{doc.title || `Document ${doc.id}`}</span></DocLink>
                                {!document && (
                                  <button type="button" className="shrink-0 text-xs font-normal text-muted-foreground hover:text-foreground hover:underline" title="Show everything automation did with this document" onClick={() => filter(() => setDocument({ id: doc.id, title: doc.title }))}>
                                    history
                                  </button>
                                )}
                              </span>
                            ))}
                            {documents.length > 3 && <span className="text-xs font-normal text-muted-foreground">and {documents.length - 3} more</span>}
                          </p>
                          <ul className="space-y-0.5">
                            {summary.steps.map((step, index) => {
                              const Icon = STATUS_ICON[step.status]
                              return (
                                <li key={index} className="flex items-start gap-1.5 text-sm">
                                  <Icon className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', STATUS_TONE[step.status])} />
                                  <span className={cn('min-w-0 break-words', step.status === 'error' && 'text-destructive', step.status === 'skipped' && 'text-muted-foreground')}>{step.text}</span>
                                </li>
                              )
                            })}
                          </ul>
                          <p className="text-xs text-muted-foreground">
                            {handler ? (run.handlerType === 'hook' ? 'Hook' : 'Rule') : (
                              <button type="button" className="inline text-left hover:text-foreground hover:underline" title="Show only this one" onClick={() => filter(() => setHandler(run.handler))}>
                                {run.handlerType === 'hook' ? `Hook ${summary.handler}` : summary.handler}
                              </button>
                            )}
                            {trigger && <> · {trigger}</>}
                            {' · '}<span title={new Date(run.ts).toLocaleString()}>{relativeTime(run.ts)}</span>
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <Button size="sm" variant="ghost" className="h-8 px-2 touch-target" aria-expanded={open} onClick={() => setOpenRun(open ? null : { runId: run.runId, run: null })}>
                            Details <ChevronDown className={cn('ml-1 h-3.5 w-3.5 transition-transform', open && 'rotate-180')} />
                          </Button>
                          {run.handlerType !== 'dispatch' && (
                            <Button size="sm" variant="ghost" className="h-8 px-2 touch-target" title="Run it again on this document" disabled={replaying !== null} onClick={() => void replay(run)}>
                              <RotateCcw className={cn('h-3.5 w-3.5', replaying === run.runId && 'animate-spin')} />{run.status === 'error' && <span className="ml-1">Retry</span>}
                            </Button>
                          )}
                        </div>
                      </li>
                      {open && openRun && <li className="bg-muted/30 p-3"><RunDetails state={openRun} /></li>}
                    </Fragment>
                  )
                })}
              </ul>
            )}
          </div>
          {runs !== null && shown.length > 0 && hidden > 0 && (
            <p className="text-xs text-muted-foreground">{hidden} skipped {hidden === 1 ? 'run is' : 'runs are'} hidden. Tick “Skipped too” to see them.</p>
          )}
        </>
      )}
    </div>
  )
}

// The log one run wrote while it worked: what an agent was asked and answered,
// how a notification went out, where a file landed.
function RunDetails({ state }: { state: { runId: string; run: HookRun | null; error?: string } }) {
  if (state.error) return <p className="text-xs text-destructive">{state.error}</p>
  if (!state.run) return <p className="text-xs text-muted-foreground">Loading…</p>
  const run = state.run
  const levelClass: Record<string, string> = { error: 'text-destructive', warn: 'text-warning', info: 'text-foreground', debug: 'text-muted-foreground' }
  return (
    <div className="space-y-2 text-xs">
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
        <span>{new Date(run.ts).toLocaleString()}</span>
        <span>took {run.durationMs} ms</span>
        <span>on <span className="font-mono">{run.event}</span></span>
        <span>run <span className="select-all font-mono">{run.runId}</span></span>
      </p>
      {run.trace && run.trace.length > 0 ? (
        <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-all rounded-md border bg-background p-2 font-mono text-[11px] leading-relaxed">
          {run.trace.map((line, index) => (
            <span key={index} className={cn('block', levelClass[line.level])}>
              <span className="text-muted-foreground">+{String(line.t).padStart(5, ' ')}ms </span>
              {line.msg}
            </span>
          ))}
        </pre>
      ) : (
        <p className="text-muted-foreground">This run wrote no log.</p>
      )}
    </div>
  )
}

const CHECK_LABELS: Record<string, string> = {
  event: 'what happened', schema: 'kind of item', path: 'folder', pathExact: 'folder', eventPathExact: 'folder it was filed into', mime: 'file type',
  filename: 'file name', from: 'sender', to: 'recipient', subject: 'subject', body: 'text', url: 'link', attachment: 'attachment',
}

function Explanation({ result, onClose }: { result: ExplainResult; onClose: () => void }) {
  const matching = result.rules.filter((rule) => rule.matched)
  return (
    <section className="rounded-xl border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">{matching.length ? `${matching.length} of ${result.rules.length} rules match this document` : `None of the ${result.rules.length} rules match this document`}</h3>
          <p className="text-xs text-muted-foreground">Checked as if it had just been added, against the folders it is in now.</p>
        </div>
        <Button size="sm" variant="ghost" className="h-7 w-7 p-0" aria-label="Close" onClick={onClose}><X className="h-4 w-4" /></Button>
      </div>
      <ul className="mt-3 space-y-2">
        {result.rules.map((rule) => {
          const failed = rule.checks.filter((check) => !check.matched)
          return (
            <li key={rule.id} className="flex items-start gap-2 text-sm">
              {rule.matched ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" /> : <Minus className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}
              <span className="min-w-0">
                <span className={cn('font-medium', !rule.matched && 'text-muted-foreground')}>{rule.description || rule.id}</span>
                {!rule.enabled && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">turned off</span>}
                {failed.length > 0 && (
                  <span className="block text-xs text-muted-foreground">
                    Does not fit: {failed.map((check) => `${CHECK_LABELS[check.key] ?? check.key} (wants ${typeof check.expected === 'string' ? check.expected : JSON.stringify(check.expected)})`).join(', ')}
                  </span>
                )}
              </span>
            </li>
          )
        })}
      </ul>
      {result.hooks.length > 0 && <p className="mt-3 text-xs text-muted-foreground">Hooks that would also run: {result.hooks.map((hook) => hook.path).join(', ')}. A hook decides in its own code.</p>}
    </section>
  )
}
