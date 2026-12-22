import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ArrowRight, FolderTree, HardDrive, Loader2, Pencil, Play, Plus, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/components/ui/use-toast'
import { cn } from '@/lib/utils'
import { DocumentActionDialog } from '@/components/common/document-action-dialog'
import { LinkToCard } from '@/components/menu/shared/LinkToCard'
import { VIRTUAL_TREE_TABS } from '@/components/menu/shared/tree-picker-utils'
import { LinkPlacementPanel } from '@/components/menu/shared/LinkPlacementPanel'
import { StoragePolicyPanel } from '@/components/menu/shared/StoragePolicyPanel'
import { RuleBuilder, ExistingRuleReview } from '@/components/workspace/rule-builder'
import { invalidateStoragePolicies, useStoragePolicies } from '@/hooks/useStoragePolicies'
import { relativeTime, type RunStat } from '@/lib/activity'
import {
  PLACEMENT_KINDS, VERB_LABELS, describeEnd, endOfSelector, listPlacements, placementWarnings,
  type PlaceEnd, type Placement, type PlacementKind, type PlaceSpace,
} from '@/lib/placement'
import { updateHookRules, type HookRule, type RulePrefill } from '@/services/hooks'
import { startRuleBackfill } from '@/services/rule-backfill'
import {
  applyStoragePolicyAll, cancelBlockedStorageOperations, cancelStorageOperation, retryBlockedStorageOperations, retryStorageOperation,
  saveStoragePolicies,
} from '@/services/storage-policies'

const OPEN_COPIES_SHOWN = 25

const sourceSpace = (kind: PlacementKind): PlaceSpace => (kind.startsWith('backend') ? 'backend' : 'virtual')

// Each kind has one editor: a storage policy keeps a tree folder on a backend,
// a store rule copies a backend folder, and a link rule files into a tree.
function editorFor(kind: PlacementKind, from: string): Editor {
  if (kind === 'virtual-backend') return { step: 'policy', path: from }
  if (kind === 'backend-backend') return { step: 'rule', prefill: { kind: 'store', path: from } }
  return { step: 'link', from }
}

function End({ end, strong }: { end: PlaceEnd; strong?: boolean }) {
  const Icon = end.space === 'backend' ? HardDrive : FolderTree
  return (
    <span className={cn('inline-flex min-w-0 items-start gap-1.5', strong && 'font-medium')}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 break-words">{describeEnd(end)}</span>
    </span>
  )
}

/** A new placement asked for from a tree menu: the folder, and the side it goes to when that is settled. */
export interface PlacementStart { from: string; to?: PlaceSpace }

type Editor =
  | { step: 'kind'; from?: string }
  | { step: 'source'; kind: PlacementKind }
  | { step: 'link'; from: string }
  | { step: 'policy'; path: string; placement?: Placement }
  | { step: 'rule'; ruleId?: string; prefill?: RulePrefill }

/**
 * Where what arrives also goes: every storage policy and every rule that only
 * files or stores, as one list of "from → to", grouped by which side is a
 * backend and which a tree.
 */
export function PlacementPanel({ workspaceId, rules, stats, loadRules, actions, batchLimit, startFrom, onStartConsumed, onShowActivity, onOpenJson }: {
  workspaceId: string
  actions: ReactNode
  rules: HookRule[] | null
  stats: Record<string, RunStat>
  loadRules: () => void
  batchLimit: number
  startFrom?: PlacementStart | null
  onStartConsumed?: () => void
  onShowActivity: (handler: string) => void
  onOpenJson: () => void
}) {
  const { showToast, showProgress } = useToast()
  const { policies, revision, status, loading: policiesLoading, error: policiesError, refresh } = useStoragePolicies(workspaceId)
  const [busy, setBusy] = useState<string | null>(null)
  const [progress, setProgress] = useState('')
  const [review, setReview] = useState<{ rule: HookRule; mode: 'enable' | 'apply' } | null>(null)
  const [editor, setEditor] = useState<Editor | null>(null)

  // A folder handed in from a tree menu opens its editor, or the choice of
  // direction when the menu left that open.
  const [prevStart, setPrevStart] = useState<PlacementStart | null | undefined>(null)
  if (startFrom !== prevStart) {
    setPrevStart(startFrom)
    if (startFrom) setEditor(startFrom.to ? editorFor(`${endOfSelector(startFrom.from).space}-${startFrom.to}` as PlacementKind, startFrom.from) : { step: 'kind', from: startFrom.from })
  }
  useEffect(() => { if (startFrom) onStartConsumed?.() }, [startFrom, onStartConsumed])

  const placements = useMemo(() => listPlacements(policies, rules ?? []), [policies, rules])
  const warnings = useMemo(() => placementWarnings(placements), [placements])
  const fail = (err: unknown, fallback: string) => showToast({ title: fallback, description: err instanceof Error ? err.message : undefined, variant: 'destructive' })

  const changed = () => { invalidateStoragePolicies(workspaceId); loadRules(); window.dispatchEvent(new CustomEvent('workspace:tree:refresh')) }

  const toggle = async (placement: Placement) => {
    if (placement.rule && !placement.enabled) {
      setReview({ rule: { ...placement.rule, enabled: true }, mode: 'enable' })
      return
    }
    setBusy(placement.key)
    try {
      if (placement.policy) await saveStoragePolicies(workspaceId, policies.map((p) => (p.id === placement.policy!.id ? { ...p, enabled: !p.enabled } : p)), revision)
      else await updateHookRules(workspaceId, (list) => list.map((r) => (r.id === placement.rule!.id ? { ...r, enabled: false } : r)))
      changed()
    } catch (err) { fail(err, 'Could not change the placement') } finally { setBusy(null) }
  }

  const remove = async (placement: Placement) => {
    const from = describeEnd(placement.from[0])
    const kept = placement.verb === 'link' ? 'Documents already filed stay filed.' : 'Files already stored there stay where they are.'
    if (!window.confirm(`Remove the placement from ${from}? ${kept}`)) return
    setBusy(placement.key)
    try {
      if (placement.policy) await saveStoragePolicies(workspaceId, policies.filter((p) => p.id !== placement.policy!.id), revision)
      else await updateHookRules(workspaceId, (list) => list.filter((r) => r.id !== placement.rule!.id))
      changed()
    } catch (err) { fail(err, 'Could not remove the placement') } finally { setBusy(null) }
  }

  const apply = async (placement: Placement) => {
    setBusy(placement.key)
    try {
      if (placement.policy) {
        setProgress('Checking existing files…')
        const preview = await applyStoragePolicyAll(workspaceId, placement.policy.id, undefined, { dryRun: true })
        if (!window.confirm('Run “' + placement.name + '” on all current matches? The preview found ' + preview.matched + ' files and ' + preview.folders + ' folders.')) return
        setProgress('Going through what is there…')
        const totals = await applyStoragePolicyAll(workspaceId, placement.policy.id, (_page, t) => setProgress(`${t.matched} documents and ${t.folders} folders so far…`))
        showToast({
          title: totals.failed ? 'Some could not be planned' : 'Copies queued',
          description: `${totals.matched} documents and ${totals.folders} folders${totals.failed ? `, ${totals.failed} failed. See “Copies in progress” below.` : '. They are copied in the background.'}`,
          variant: totals.failed ? 'destructive' : undefined,
        })
        void refresh()
      } else if (placement.rule) {
        setReview({ rule: placement.rule, mode: 'apply' })
      }
    } catch (err) { fail(err, 'Could not apply the placement') } finally { setBusy(null); setProgress('') }
  }

  const edit = (placement: Placement) => setEditor(placement.policy
    ? { step: 'policy', path: placement.policy.path, placement }
    : { step: 'rule', ruleId: placement.rule!.id })

  const begin = (kind: PlacementKind, from?: string) => setEditor(from ? editorFor(kind, from) : { step: 'source', kind })

  const open = status?.operations?.operations.filter((op) => op.state !== 'complete') ?? []
  const counts = status?.counts
  const openCount = counts ? counts.pending + counts.running + counts.blocked : open.length
  const blocked = counts?.blocked ?? open.filter((op) => op.state === 'blocked').length
  const loading = rules === null || (policiesLoading && !policies.length)
  const kindsFor = (from?: string) => PLACEMENT_KINDS.filter(({ kind }) => !from || sourceSpace(kind) === endOfSelector(from).space)

  const chooser = (from?: string) => (
    <div className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-3">
      {kindsFor(from).map(({ kind, title, blurb }) => {
        const [left, right] = kind.split('-') as [PlaceSpace, PlaceSpace]
        const LeftIcon = left === 'backend' ? HardDrive : FolderTree
        const RightIcon = right === 'backend' ? HardDrive : FolderTree
        return (
          <button
            key={kind} type="button" onClick={() => begin(kind, from)}
            className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/50 hover:bg-accent/40"
          >
            <span className="flex items-center gap-2 text-muted-foreground"><LeftIcon className="h-5 w-5" /><ArrowRight className="h-4 w-4" /><RightIcon className="h-5 w-5" /></span>
            <span className="text-base font-semibold leading-6">{title}</span>
            <span className="break-words text-sm leading-relaxed text-muted-foreground">{blurb}</span>
          </button>
        )
      })}
    </div>
  )

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-[1_1_20rem] text-sm text-muted-foreground">
          Use a placement to file or store everything in a folder. Use a rule to add conditions or other actions.
        </p>
        {actions}
        <Button variant="outline" onClick={() => setEditor({ step: 'kind' })} disabled={editor?.step === 'kind'}><Plus className="mr-1.5 h-4 w-4" />New placement</Button>
      </div>

      {policiesError && <p role="alert" className="text-sm text-destructive">{policiesError}</p>}
      {status?.error && <p role="alert" className="text-sm text-destructive">{status.error.message}</p>}

      {review && <DocumentActionDialog label="Review placement" onClose={() => setReview(null)}>
        <div className="p-4"><ExistingRuleReview workspaceId={workspaceId} rule={review.rule} mode={review.mode} limit={batchLimit} busy={busy !== null}
          onBack={() => setReview(null)}
          onConfirm={async (ids, event) => {
            const { rule, mode } = review
            if (mode === 'enable') {
              setBusy(rule.id)
              try {
                await updateHookRules(workspaceId, list => {
                  const existing = list.find(r => r.id === rule.id)
                  if (JSON.stringify(existing) !== JSON.stringify({ ...rule, enabled: false })) throw new Error('This placement changed. Reload and review it again.')
                  return list.map(r => r.id === rule.id ? rule : r)
                })
                changed()
              } catch (error) { fail(error, 'Could not enable placement'); return } finally { setBusy(null) }
            }
            setReview(null)
            if (ids.length) void startRuleBackfill(showProgress, workspaceId, [rule.id], { ids, event }).then(loadRules)
          }} /></div>
      </DocumentActionDialog>}
      {editor?.step === 'kind' && (
        <DocumentActionDialog label="New placement" onClose={() => setEditor(null)}>
        <section className="space-y-3 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-base font-semibold">{editor.from ? 'Where should it go?' : 'What should go where?'}</h3>
              {editor.from && <p className="mt-1 text-sm text-muted-foreground">From <End end={endOfSelector(editor.from)} strong /></p>}
            </div>
            <Button size="sm" variant="ghost" onClick={() => setEditor(null)}><X className="mr-1 h-4 w-4" />Close</Button>
          </div>
          {chooser(editor.from)}
        </section>
        </DocumentActionDialog>
      )}

      {loading ? (
        <p className="rounded-xl border p-6 text-center text-sm text-muted-foreground">Loading…</p>
      ) : (
        PLACEMENT_KINDS.map(({ kind, title, blurb }) => {
          const group = placements.filter((placement) => placement.kind === kind)
          if (!group.length) return null
          return (
            <section key={kind} className="space-y-3">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
                <p className="text-sm text-muted-foreground">{blurb}</p>
              </div>
              {group.map((placement) => {
                const isBusy = busy === placement.key
                const stat = placement.rule ? stats[placement.rule.id] : undefined
                const noApply = placement.rule?.when.eventPathExact !== undefined
                const verb = VERB_LABELS[placement.verb]
                return (
                  <article key={placement.key} className={cn('rounded-xl border bg-card p-4', !placement.enabled && 'opacity-60')}>
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0 flex-1 space-y-1.5 text-sm">
                        {placement.from.map((end, index) => <p key={`from-${index}`}><End end={end} strong /></p>)}
                        {placement.to.map((end, index) => (
                          <p key={`to-${index}`} className="flex items-start gap-1.5">
                            <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                            <End end={end} />
                          </p>
                        ))}
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-xs text-muted-foreground">
                          <span className="rounded-full bg-muted px-2 py-0.5 font-medium text-foreground" title={verb.hint}>{verb.label}</span>
                          {(placement.enabled ? placement.details : [...placement.details, 'turned off']).map((detail, index) => (
                            <span key={detail}>{index > 0 && <span aria-hidden className="mr-2">·</span>}{detail}</span>
                          ))}
                          {placement.rule?.proposedBy && !placement.enabled && <span className="rounded-full bg-primary/15 px-2 py-0.5 font-medium text-primary">suggested by {placement.rule.proposedBy.agent}</span>}
                        </p>
                        {placement.name && placement.engine === 'policy' && <p className="text-xs text-muted-foreground">{placement.name}</p>}
                        {(warnings.get(placement.key) ?? []).map((warning) => (
                          <p key={warning} className="flex items-start gap-1.5 text-xs text-warning"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{warning}</p>
                        ))}
                        {stat && (
                          <button type="button" className={cn('text-left text-xs text-muted-foreground underline-offset-2 hover:underline', stat.last.status === 'error' && 'text-destructive')} title="Show what it did" onClick={() => onShowActivity(placement.rule!.id)}>
                            ran {stat.count}×{stat.errors ? `, ${stat.errors} failed` : ''} · last {relativeTime(stat.last.ts)}
                          </button>
                        )}
                        {isBusy && progress && <p role="status" className="text-xs text-muted-foreground">{progress}</p>}
                      </div>
                      <Switch checked={placement.enabled} disabled={isBusy} onClick={() => void toggle(placement)} label={placement.enabled ? 'Turn off' : 'Turn on'} />
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Button
                        variant="outline" size="sm" disabled={busy !== null || !placement.enabled || noApply}
                        title={noApply ? 'This one reacts to the moment something is filed, so it cannot be applied to what is there already.' : 'Go through what is in the folder already'}
                        onClick={() => void apply(placement)}
                      >
                        {isBusy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Play className="mr-1 h-3.5 w-3.5" />}Apply to existing
                      </Button>
                      <Button variant="outline" size="sm" disabled={isBusy} onClick={() => edit(placement)}><Pencil className="mr-1 h-3.5 w-3.5" />Edit</Button>
                      <Button variant="ghost" size="sm" disabled={isBusy} className="text-destructive hover:text-destructive" onClick={() => void remove(placement)}><Trash2 className="mr-1 h-3.5 w-3.5" />Remove</Button>
                    </div>
                  </article>
                )
              })}
            </section>
          )
        })
      )}

      {openCount > 0 && (
        <details className="rounded-xl border p-4">
          <summary className="cursor-pointer select-none text-sm font-semibold">
            Copies in progress <span className="font-normal text-muted-foreground">({openCount}{blocked ? `, ${blocked} waiting for a retry` : ''})</span>
          </summary>
          <p className="mt-1 text-xs text-muted-foreground">Files that have not reached every destination yet. One that is stuck waits for a retry; dismissing it gives up that copy and leaves the file where it is.</p>
          {blocked > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => { void retryBlockedStorageOperations(workspaceId).then(refresh).catch((err) => fail(err, 'Retry failed')) }}>Retry all</Button>
              <Button size="sm" variant="outline" onClick={() => { void cancelBlockedStorageOperations(workspaceId).then(refresh).catch((err) => fail(err, 'Could not dismiss them')) }}>Dismiss all</Button>
            </div>
          )}
          <ul className="mt-3 divide-y text-xs">
            {open.slice(0, OPEN_COPIES_SHOWN).map((op) => (
              <li key={op.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                <div className="min-w-0">
                  {op.outcomes.map((target) => <p key={`${target.backend}:${target.key}`} className="break-all">{target.backend}/{target.key} <span className="text-muted-foreground">({target.state})</span></p>)}
                  {op.error?.message && <p className="text-destructive">{op.error.message}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground">{op.state === 'blocked' ? 'stuck' : op.state}</span>
                  {op.state === 'blocked' && <Button size="sm" variant="outline" onClick={() => { void retryStorageOperation(workspaceId, op.id).then(refresh).catch((err) => fail(err, 'Retry failed')) }}>Retry</Button>}
                  {op.state === 'blocked' && <Button size="sm" variant="ghost" onClick={() => { void cancelStorageOperation(workspaceId, op.id).then(refresh).catch((err) => fail(err, 'Could not dismiss this copy')) }}>Dismiss</Button>}
                </div>
              </li>
            ))}
          </ul>
          {openCount > OPEN_COPIES_SHOWN && <p className="mt-2 text-xs text-muted-foreground">Showing the first {OPEN_COPIES_SHOWN} of {openCount}.</p>}
        </details>
      )}

      {editor?.step === 'source' && (
        <DocumentActionDialog label="Choose source folder" onClose={() => setEditor(null)}>
          <LinkToCard
            sizeClassName="h-full w-full rounded-none border-0 shadow-none" fixedWorkspaceName={workspaceId} multiple={false}
            tabs={sourceSpace(editor.kind) === 'backend' ? ['backends'] : VIRTUAL_TREE_TABS}
            title={sourceSpace(editor.kind) === 'backend' ? 'From which backend folder?' : 'From which folder?'} confirmLabel="Use folder"
            onClose={() => setEditor(null)}
            onConfirm={(paths, target) => {
              if (!paths[0]) return
              const tree = sourceSpace(editor.kind) === 'backend' ? 'backends' : target.treeType === 'context' ? 'ctx' : target.treeName === 'directory' ? 'dir' : target.treeName
              begin(editor.kind, `${tree}:${paths[0]}`)
            }}
          />
        </DocumentActionDialog>
      )}

      {editor?.step === 'link' && (
        <LinkPlacementPanel
          workspaceId={workspaceId} source={editor.from} onClose={() => setEditor(null)} onSaved={changed}
          onAddConditions={(rule) => setEditor({ step: 'rule', prefill: { kind: 'document', rule } })}
        />
      )}

      {editor?.step === 'policy' && (
        <StoragePolicyPanel
          workspaceId={workspaceId} path={editor.path} policy={editor.placement?.policy}
          onClose={() => setEditor(null)} onSaved={() => { changed(); void refresh() }}
        />
      )}

      {editor?.step === 'rule' && (
        <DocumentActionDialog label={editor.ruleId ? 'Edit placement' : 'New placement'} onClose={() => setEditor(null)}>
          <div className="p-5">
            <RuleBuilder
              workspaceId={workspaceId} backfillLimit={batchLimit}
              {...(editor.ruleId ? { editRuleId: editor.ruleId } : { createOnly: true, prefill: editor.prefill })}
              onCreated={() => { setEditor(null); changed() }} onCancel={() => setEditor(null)}
              onOpenJson={() => { setEditor(null); onOpenJson() }}
            />
          </div>
        </DocumentActionDialog>
      )}
    </div>
  )
}
