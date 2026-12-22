import { useEffect, useState } from 'react'
import { ArrowDown, FolderSymlink, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DocumentActionDialog } from '@/components/common/document-action-dialog'
import { RuleReview } from '@/components/workspace/rule-review'
import { LinkToCard } from './LinkToCard'
import { buildLinkPlacementRule, describeEnd, endOfSelector, holdsSubfolders } from '@/lib/placement'
import { useToast } from '@/components/ui/use-toast'
import { appendHookRules, type HookRule } from '@/services/hooks'
import { startRuleBackfill } from '@/services/rule-backfill'
import { listWorkspaceTrees } from '@/services/workspace'

/**
 * Sets up a placement that files: what arrives in one folder (of a backend or
 * of a tree) is also filed into folders of the context and directory trees.
 * Nothing is copied; the file stays where it is.
 */
export function LinkPlacementPanel({ workspaceId, source, onClose, onSaved, onAddConditions }: {
  workspaceId: string
  /** Tree-qualified source folder: `backends:/workspace/home/Scans`, `ctx:/Travel`, `dir:/Trips`. */
  source: string
  onClose: () => void
  onSaved?: () => void
  /** Continue in the full rule form, to file only what matches a sender, a subject, a file type. */
  onAddConditions?: (rule: HookRule) => void
}) {
  const [destinations, setDestinations] = useState<string[]>([])
  const [picker, setPicker] = useState(false)
  const [subfolders, setSubfolders] = useState(false)
  const [review, setReview] = useState<HookRule | null>(null)
  const [ruleId] = useState(() => `place-${crypto.randomUUID().slice(0, 8)}`)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { showToast, showProgress } = useToast()
  const close = () => { if (!busy) onClose() }
  const from = endOfSelector(source)
  const fromBackend = from.space === 'backend'
  // The built-in trees say their type in the selector. A tree with a name of
  // its own is looked up, and offers no sub-folders until its type is known.
  const [namedTreeType, setNamedTreeType] = useState<string | undefined>()
  const nests = holdsSubfolders(from, namedTreeType)
  const named = holdsSubfolders(from) === null
  useEffect(() => {
    if (!named) return
    let cancelled = false
    listWorkspaceTrees(workspaceId)
      .then(trees => { if (!cancelled) setNamedTreeType(trees.find(tree => tree.name === from.where)?.type ?? 'context') })
      .catch(() => {})
    return () => { cancelled = true }
  }, [workspaceId, named, from.where])
  const sample = (root: string) => `${root.replace(/\/+$/, '')}/${subfolders ? 'Sub-folder/' : ''}example.pdf`

  const build = () => buildLinkPlacementRule(ruleId, source, destinations, subfolders)

  const save = async (ids: number[], event?: string) => {
    if (busy || !review) return
    setBusy(true)
    setError('')
    try {
      const rule = review
      await appendHookRules(workspaceId, rule)
      if (ids.length) void startRuleBackfill(showProgress, workspaceId, [rule.id], { ids, event })
      else showToast({ title: 'Placement saved', description: 'What arrives from now on is filed automatically.' })
      onSaved?.()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the placement')
    } finally { setBusy(false) }
  }

  const addConditions = () => {
    try { onAddConditions?.(build()) } catch (err) { setError(err instanceof Error ? err.message : 'Choose a destination first') }
  }

  if (review) return <DocumentActionDialog label="Review placement" onClose={close}>
    <div className="p-4">
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <RuleReview workspaceId={workspaceId} rule={review} mode="create" busy={busy}
        when={'When an item is filed in ' + describeEnd(from) + (subfolders ? ' or a subfolder' : ' directly')}
        steps={destinations.map(selector => 'Also show in ' + describeEnd(endOfSelector(selector)) + (subfolders ? ' with the same subfolders' : ''))}
        onBack={() => setReview(null)} onConfirm={save} />
    </div>
  </DocumentActionDialog>

  return <DocumentActionDialog label={picker ? 'Choose folders' : 'File into a tree'} onClose={picker ? () => setPicker(false) : close}>
    {picker ? <LinkToCard fixedWorkspaceName={workspaceId} title="File into…" confirmLabel="Add folders" sizeClassName="h-full w-full rounded-none border-0 shadow-none" onClose={() => setPicker(false)} onConfirm={(paths, target) => {
      setDestinations(prev => {
        const next = [...prev]
        for (const path of paths) {
          const selector = `${target.treeType === 'context' ? 'ctx' : target.treeName === 'directory' ? 'dir' : target.treeName}:${path}`
          if (!next.includes(selector)) next.push(selector)
        }
        return next
      })
      setPicker(false)
    }} /> : <div className="flex h-full min-h-0 flex-col">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b p-5">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><FolderSymlink className="h-5 w-5" />File into a tree</h2>
          <button type="button" onClick={close} disabled={busy} aria-label="Close" className="p-1 disabled:opacity-40"><X className="h-4 w-4" /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          <div>
            <p className="text-xs text-muted-foreground">{fromBackend ? 'What arrives in this backend folder' : 'What is filed into this folder'}</p>
            <p className="mt-1 break-words text-sm font-medium">{describeEnd(from)}</p>
          </div>
          <div className="space-y-2">
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><ArrowDown className="h-3.5 w-3.5" />is also filed into</p>
            {destinations.map(selector => <div key={selector} className="flex items-center gap-2 rounded-lg border p-2 text-sm">
              <p className="min-w-0 flex-1 break-words">{describeEnd(endOfSelector(selector))}</p>
              <button type="button" aria-label={`Remove ${describeEnd(endOfSelector(selector))}`} disabled={busy} onClick={() => setDestinations(prev => prev.filter(item => item !== selector))}><X className="h-4 w-4" /></button>
            </div>)}
            <Button variant="outline" size="sm" disabled={busy} onClick={() => setPicker(true)}><Plus className="mr-1 h-4 w-4" />Add folder…</Button>
            <p className="text-xs text-muted-foreground">Nothing is copied or moved. {fromBackend ? 'The file stays on its backend and shows up in these folders.' : 'The document shows up in these folders as well.'}</p>
          </div>
          <fieldset disabled={busy} className="space-y-3 text-sm">
            {nests && <label className="flex items-start gap-2"><input type="checkbox" checked={subfolders} onChange={e => setSubfolders(e.target.checked)} className="mt-1" />Include sub-folders, and recreate them below each destination</label>}
            {nests === false && <p className="text-xs text-muted-foreground">This folder only. In a context tree a deeper path is a narrower context, so it takes a placement of its own.</p>}
            {subfolders && destinations.some(selector => endOfSelector(selector).where === 'context') && <p className="text-xs text-muted-foreground">Below a context folder each sub-folder becomes a context of the same name. A file from 2026/Invoices is then also found at any other context path made of names it holds, for example /Invoices. A directory folder keeps sub-folders as plain folders.</p>}
          </fieldset>
          {!!destinations.length && <div className="space-y-2 rounded-lg border bg-muted/30 p-3 text-xs" aria-label="Example">
            <h3 className="text-sm font-medium">Example</h3>
            {destinations.map(selector => <p key={`example:${selector}`} className="break-all">
              {sample(describeEnd(from))}<br /><span className="text-muted-foreground">shows up as </span>{sample(describeEnd(endOfSelector(selector)))}
            </p>)}
          </div>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t p-3">
          {onAddConditions && <Button variant="ghost" disabled={busy || !destinations.length} title="File only what matches a sender, a subject or a file type" onClick={addConditions}>Add conditions…</Button>}
          <Button disabled={busy || !destinations.length} onClick={() => {
            try { setError(''); setReview(build()) } catch (err) { setError(err instanceof Error ? err.message : 'Check your folders.') }
          }}>Preview</Button>
        </div>
      </div>}
    </DocumentActionDialog>
}
