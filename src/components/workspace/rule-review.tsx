import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowLeft, Check, Loader2, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { BACKFILL_MAX_LIMIT, DEFAULT_BACKFILL_LIMIT, getRules, previewRule, type HookRule, type RulePreview } from '@/services/hooks'
import { downloadSummary, folderLabel, previewSelection } from '@/lib/automation-preview'

export interface RuleReviewProps {
  workspaceId: string
  rule: HookRule
  when: string
  steps: string[]
  limit?: number
  mode: 'create' | 'edit' | 'apply' | 'enable'
  busy: boolean
  onBack: () => void
  onConfirm: (ids: number[], event?: string) => void
}

export function RuleReview({ workspaceId, rule, mode, when, steps, limit = DEFAULT_BACKFILL_LIMIT, busy, onBack, onConfirm }: RuleReviewProps) {
  const [page, setPage] = useState<RulePreview>()
  const [offset, setOffset] = useState(0)
  const [retry, setRetry] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [choice, setChoice] = useState<'none' | 'one' | 'all'>(mode === 'apply' ? 'all' : 'none')
  const [selected, setSelected] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  useEffect(() => {
    const controller = new AbortController()
    previewRule(workspaceId, rule, limit, offset, controller.signal).then(result => {
      if (controller.signal.aborted) return
      setPage(old => {
        if (!offset || !old) return result
        const rows = new Map([...old.results, ...result.results].map(row => [row.docId, row]))
        return { ...result, processed: offset + result.processed, results: [...rows.values()] }
      })
    }).catch(err => {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Could not check the workspace.')
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [workspaceId, rule, limit, offset, retry])

  const rows = page?.results || []
  const sample = rows.find(row => row.docId === selected) || rows[0]
  const ids = page ? previewSelection(page, choice, sample?.docId) : []
  const action = rule.then[0]
  const download = action.action === 'download' ? downloadSummary(rule, sample) : null
  const videos = new Set(rows.map(r => r.videoId).filter(Boolean))
  const blocked = page?.issues.some(issue => issue.blocking)
  const destructive = rule.then.some(a => a.deleteSource || ['delete', 'destroy', 'unstore'].includes(a.action) || a.mode === 'move' || a.onConflict === 'overwrite')
  const [accepted, setAccepted] = useState(false)
  const title = { create: 'Create automation', edit: 'Save changes', apply: 'Run', enable: 'Enable automation' }[mode]
  const confirmLabel = ids.length ? (mode === 'apply' ? 'Run' : { create: 'Create', edit: 'Save', enable: 'Enable' }[mode] + ' & run') + ' on ' + ids.length + (ids.length === 1 ? ' item' : ' items') : title
  const [checking, setChecking] = useState(false)
  const confirm = async () => {
    if (mode === 'apply') {
      setChecking(true)
      try {
        const current = (await getRules(workspaceId)).find(item => item.id === rule.id)
        if (JSON.stringify(current) !== JSON.stringify(rule)) {
          setError('The saved automation changed or could not be read. Cancel and reopen it to check the latest version.')
          return
        }
      } finally { setChecking(false) }
    }
    onConfirm(ids, page?.event)
  }
  const valid = !checking && !loading && !error && page && !blocked && (mode !== 'apply' || ids.length) && ids.length <= BACKFILL_MAX_LIMIT && (!destructive || accepted)
  return (
    <div className="space-y-5 p-1 sm:p-3 text-sm [overflow-wrap:anywhere]">
      <div>
        <div className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground"><ShieldCheck className="size-4" /> Read-only preview · No changes made</div>
        <h2 tabIndex={-1} ref={heading} className="text-xl font-semibold outline-none">{rule.description || 'Review automation'}</h2>
      </div>
      <section className="space-y-3 rounded-xl border bg-card p-4">
        <p>{when}</p>
        <ol className="space-y-2">{steps.map((step, i) => <li key={i} className="flex items-start gap-2"><span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-medium text-primary">{i + 1}</span><span>{step}</span></li>)}</ol>
        {rule.then.some(action => action.action === 'agent' || action.action === 'script') && <p className="text-muted-foreground">This preview checks the trigger only. Scripts and agents can make additional changes when they run.</p>}
        {rule.approval && <p>Each match goes to Approvals before any action runs.</p>}
        {rule.cascade && <p>Includes changes made by other automations.</p>}
        {download && <dl className="grid gap-2 border-t pt-3 sm:grid-cols-2">
          <div><dt className="text-xs text-muted-foreground">Save files to</dt><dd className="font-medium">{download.storage}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Show in Canvas</dt><dd className="font-medium">{download.filing}</dd></div>
          {sample && <div className="sm:col-span-2 text-xs text-muted-foreground">Example for “{sample.title}”</div>}
        </dl>}
      </section>
      {page?.issues.map(issue => <div key={issue.message} role="alert" className="flex gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3"><AlertTriangle className="size-5 shrink-0"/><span>{issue.message}</span></div>)}
      {page?.futureOnly ? <p>This rule needs the original filing event. Only new events can trigger it.</p> : page && (
        <section className="space-y-3">
          <h3 className="text-base font-semibold">{rows.length} {rows.length === 1 ? 'match' : 'matches'}{download && action.kind === 'video' && videos.size > 0 && rows.every(r => r.videoId) && ' · ' + videos.size + ' unique YouTube ' + (videos.size === 1 ? 'video' : 'videos')}</h3>
          <p className="text-muted-foreground">Checked {page.processed}{page.total != null && ' of ' + page.total} items using their current folders. {page.nextOffset !== null && 'Only the matches listed here can be included in this run.'}</p>
          {rows.length > 0 && <div className="max-h-52 divide-y overflow-y-auto rounded-lg border">
            {rows.map(row => <button key={row.docId} type="button" disabled={busy || checking} aria-pressed={sample === row} onClick={() => { setSelected(row.docId); setAccepted(false) }}
              className="flex w-full items-center gap-3 p-3 text-left hover:bg-accent aria-pressed:bg-primary/5">
              <span className="min-w-0 flex-1"><span className="block font-medium">{row.title}</span><span className="block text-xs text-muted-foreground">{row.folders.map(folderLabel).join(' · ') || 'No virtual folder'}</span></span>
              {sample === row && <Check className="size-4 shrink-0 text-primary"/>}
            </button>)}
          </div>}
          {page.nextOffset !== null && <Button variant="outline" disabled={loading || busy || checking} onClick={() => { setLoading(true); setOffset(page.nextOffset!); setAccepted(false); if (mode !== 'apply') setChoice('none') }}>Check more items</Button>}
          {rows.length > 0 && !blocked && rule.enabled !== false && <fieldset className="space-y-2" disabled={busy || checking || loading}>
            <legend className="mb-2 font-medium">What about existing items?</legend>
            {([['none', 'Leave existing items alone'], ['one', 'Try one item · run on the selected match'], ['all', 'Run on all listed matches (' + rows.length + ')']] as const).map(([value, text]) =>
              (value !== 'none' || mode !== 'apply') && <label key={value} className="flex cursor-pointer items-center gap-2"><input type="radio" name="existing-items" checked={choice === value} onChange={() => { setChoice(value); setAccepted(false) }}/>{text}</label>)}
          </fieldset>}
          {ids.length > BACKFILL_MAX_LIMIT && <p role="alert">Narrow the conditions to at most {BACKFILL_MAX_LIMIT} matches.</p>}
        </section>
      )}
      {loading && <p role="status" className="flex gap-2"><Loader2 className="size-4 animate-spin"/>Checking current items and required services…</p>}
      {error && <div role="alert" className="space-y-2"><p>Preview unavailable. {error}</p><Button variant="outline" onClick={() => { setError(''); setLoading(true); setRetry(retry + 1) }}>Try again</Button></div>}
      {destructive && <label className="flex gap-2 rounded-lg border border-destructive/40 p-3 text-destructive"><input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)}/>I understand this can remove, move or overwrite data.</label>}
      <div className="sticky bottom-0 space-y-3 border-t bg-popover py-3">
        <p className="text-xs text-muted-foreground">{blocked ? 'Resolve the issues above before continuing.' : mode !== 'apply' && (rule.enabled === false ? 'The rule will stay paused. ' : 'Future matches will trigger this automation. ')}{ids.length > 0 && 'This will also start a real run on ' + ids.length + (ids.length === 1 ? ' item.' : ' items.')}</p>
        <div className="flex flex-wrap justify-between gap-2">
          <Button variant="outline" disabled={busy || checking} onClick={onBack}><ArrowLeft className="mr-2 size-4"/>{mode === 'apply' || mode === 'enable' ? 'Cancel' : 'Back to setup'}</Button>
          <Button disabled={!valid} onClick={confirm}>{busy && <Loader2 className="mr-2 size-4 animate-spin"/>}{confirmLabel}</Button>
        </div>
      </div>
    </div>
  )
}
