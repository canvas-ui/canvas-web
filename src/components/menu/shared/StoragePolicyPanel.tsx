import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, FolderSync, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DocumentActionDialog } from '@/components/common/document-action-dialog'
import { listBackends, type Backend } from '@/services/workspace'
import {
  applyStoragePolicyAll, defaultPolicyFolder, newStoragePolicyId, policyTargetBackends, upsertStoragePolicy, listStoragePolicies,
  type StoragePoliciesResponse, type StoragePolicy, type StoragePolicyFilter, type StoragePolicyTarget,
} from '@/services/storage-policies'
import { VERB_LABELS, describeEnd, endOfSelector, listPlacements, placementWarnings } from '@/lib/placement'

type FilterKind = 'files' | 'images' | 'custom'

function filterKindOf(filter: StoragePolicyFilter | undefined): FilterKind {
  if (!filter || (!filter.mime && !filter.filename && (!filter.schema || filter.schema === 'file'))) return 'files'
  if (filter.mime === 'image/*' && !filter.filename && (!filter.schema || filter.schema === 'file')) return 'images'
  return 'custom'
}

function blankTarget(backend: Backend | undefined, folder: string, directories: boolean): StoragePolicyTarget {
  return {
    backend: backend?.address ?? '',
    folder,
    recursive: true,
    recreateDirectories: !!backend && directories,
    onConflict: 'error',
  }
}

/**
 * Sets up a placement that stores: what is filed into a tree folder is kept
 * in a folder on one or more storage backends, as a mirror or as copies.
 */
export function StoragePolicyPanel({ workspaceId, path, policy, initial, onClose, onSaved }: {
  workspaceId: string
  // Qualified tree folder, e.g. "ctx:/Architektúra" or "dir:/Invoices".
  path: string
  policy?: StoragePolicy
  // What a new placement starts with: its kind and its first backend.
  initial?: { kind?: 'mirror' | 'filing'; backend?: string }
  onClose: () => void
  onSaved?: (policy: StoragePolicy) => void
}) {
  const [id] = useState(() => policy?.id ?? newStoragePolicyId())
  const [kind, setKind] = useState<'mirror' | 'filing'>(policy?.kind || initial?.kind || 'mirror')
  const [description, setDescription] = useState(policy?.description ?? '')
  const [recursive, setRecursive] = useState(policy?.recursive ?? true)
  const [filterKind, setFilterKind] = useState<FilterKind>(() => filterKindOf(policy?.filter))
  const [mime, setMime] = useState(policy?.filter?.mime ?? '')
  const [filename, setFilename] = useState(policy?.filter?.filename ?? '')
  const [targets, setTargets] = useState<StoragePolicyTarget[]>(policy?.targets ?? [])
  const [snapshot, setSnapshot] = useState<StoragePoliciesResponse | null>(null)
  const [backends, setBackends] = useState<Backend[] | null>(null)
  const [review, setReview] = useState<StoragePolicy | null>(null)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const [processed, setProcessed] = useState(0)
  const [folders, setFolders] = useState(0)
  const [failed, setFailed] = useState(0)
  const close = () => { if (!busy) onClose() }

  const folderDefault = useMemo(() => defaultPolicyFolder(path), [path])
  const capabilities = useMemo(() => snapshot?.capabilities ?? {}, [snapshot])
  const candidates = useMemo(() => policyTargetBackends(backends ?? [], capabilities, kind), [backends, capabilities, kind])
  const backendByName = useMemo(() => new Map(candidates.map(b => [b.address, b])), [candidates])
  const keepsFolders = (name: string | undefined) => !!name && capabilities[name]?.directories === true

  useEffect(() => {
    let cancelled = false
    Promise.all([listBackends(workspaceId), listStoragePolicies(workspaceId)])
      .then(([list, current]) => {
        if (cancelled) return
        if (policy && JSON.stringify(current.policies.find(p => p.id === policy.id)) !== JSON.stringify(policy)) throw new Error('This placement was changed somewhere else. Close and reopen the editor.')
        setSnapshot(current)
        setBackends(list)
        // First target defaults to the first eligible backend when creating.
        const eligible = policyTargetBackends(list, current.capabilities, policy?.kind ?? initial?.kind ?? 'mirror')
        const first = eligible.find(b => b.address === initial?.backend) ?? eligible[0]
        if (first) setTargets(prev => (prev.length ? prev : [blankTarget(first, folderDefault, current.capabilities[first.address]?.directories === true)]))
      })
      .catch(err => { if (!cancelled) { setBackends([]); setError(err instanceof Error ? err.message : 'Could not load backends') } })
    return () => { cancelled = true }
  }, [workspaceId, folderDefault, policy, initial?.kind, initial?.backend])

  const updateTarget = (index: number, patch: Partial<StoragePolicyTarget>) =>
    setTargets(prev => prev.map((t, i) => (i === index ? { ...t, ...patch } : t)))

  const addTarget = (prev: StoragePolicyTarget[]) => {
    const next = candidates.find(b => !prev.some(t => t.backend === b.address)) ?? candidates[0]
    return [...prev, blankTarget(next, folderDefault, keepsFolders(next?.address))]
  }

  const changeBackend = (index: number, name: string) => {
    const current = targets[index]
    updateTarget(index, {
      backend: name,
      recreateDirectories: keepsFolders(name) ? current.recreateDirectories : false,
      onConflict: current.onConflict === 'overwrite' && !capabilities[name]?.overwrite ? 'error' : current.onConflict,
    })
  }

  const buildPolicy = (): StoragePolicy => {
    if (!targets.length) throw new Error('Add at least one backend.')
    const cleaned = targets.map(t => {
      if (!t.backend) throw new Error('Choose a backend for every destination.')
      const target: StoragePolicyTarget = {
        backend: t.backend,
        folder: t.folder.trim().replace(/^\/+|\/+$/g, ''),
        recursive: t.recursive,
        recreateDirectories: t.recreateDirectories,
        onConflict: t.onConflict ?? 'error',
      }
      if (kind === 'filing' && t.key?.trim()) target.key = t.key.trim()
      if (kind === 'filing') target.recreateDirectories = false
      if (kind === 'mirror' && target.folder.includes('{{')) throw new Error('Dates in a folder name, such as {{YYYY}}, need Copy. A mirror keeps the folder as it is.')
      return target
    })
    let filter: StoragePolicyFilter | undefined
    if (filterKind === 'images') filter = { schema: 'file', mime: 'image/*' }
    else if (filterKind === 'custom') {
      filter = { schema: 'file' }
      if (mime.trim()) filter.mime = mime.trim()
      if (filename.trim()) filter.filename = filename.trim()
    }
    return {
      id,
      kind,
      enabled: policy?.enabled ?? true,
      ...(description.trim() ? { description: description.trim() } : {}),
      path,
      recursive,
      ...(filter ? { filter } : {}),
      targets: cleaned,
    }
  }

  const save = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const next = review || buildPolicy()
      if (!saved) {
        await upsertStoragePolicy(workspaceId, next, snapshot!)
        setSaved(true)
        onSaved?.(next)
      }
      {
        setProcessed(0); setFolders(0); setFailed(0)
        await applyStoragePolicyAll(workspaceId, id, (_page, totals) => {
          setProcessed(totals.matched)
          setFolders(totals.folders)
          setFailed(totals.failed)
        })
        window.dispatchEvent(new CustomEvent('workspace:documents:refresh'))
        window.dispatchEvent(new CustomEvent('workspace:tree:refresh'))
      }
      setDone(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the placement')
    } finally { setBusy(false) }
  }

  const canSave = !!snapshot && targets.length > 0 && targets.every(t => t.backend)

  // What this placement would run into among the ones already there.
  const clashes = (() => {
    if (!snapshot || saved) return []
    try {
      const draft = { ...buildPolicy(), enabled: true }
      return placementWarnings(listPlacements([...snapshot.policies.filter(other => other.id !== id), draft], [])).get(`policy:${id}`) ?? []
    } catch { return [] }
  })()

  if (review && !saved) return <DocumentActionDialog label="Review storage" onClose={close}>
    <section className="space-y-5 p-6 text-sm [overflow-wrap:anywhere]">
      <h2 className="text-lg font-semibold">Review storage placement</h2>
      <p>Save {review.filter?.mime || 'files'}{review.filter?.filename ? ' matching ' + review.filter.filename : ''} from <strong>{describeEnd(endOfSelector(path))}</strong>{review.recursive && ' and its subfolders'}. This includes existing files and future additions.</p>
      {review.targets.map((target, index) => <div key={index} className="space-y-2 rounded-lg border p-4">
        <p className="font-medium">{[target.backend, target.folder, target.key].filter(Boolean).join('/')}</p>
        <p>{target.recursive ? 'Keep subfolders.' : 'Save files together.'} {target.onConflict === 'overwrite' ? 'Overwrite files with the same name.' : target.onConflict === 'rename' ? 'Rename files if names conflict.' : 'Stop on name conflicts.'}</p>
      </div>)}
      <p>{VERB_LABELS[review.kind === 'mirror' ? 'mirror' : 'copy'].hint}</p>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={() => setReview(null)}>Back to setup</Button>
        <Button disabled={busy} onClick={save}>Save and apply to existing files</Button></div>
    </section>
  </DocumentActionDialog>

  return (
    <DocumentActionDialog label="Store on a backend" onClose={close}>
      <div className="flex h-full flex-col overflow-hidden bg-card">
        <div className="flex h-12 shrink-0 items-center justify-between border-b px-4">
          <h2 id="storage-policy-title" className="flex items-center gap-2 text-sm font-medium"><FolderSync className="h-4 w-4" />Store on a backend</h2>
          <button type="button" onClick={close} disabled={busy} aria-label="Close" className="p-1 disabled:opacity-40"><X className="h-4 w-4" /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
          <div><p className="text-xs text-muted-foreground">What is filed into this folder</p><p className="mt-1 break-words text-sm font-medium">{describeEnd(endOfSelector(path))}</p></div>

          <fieldset disabled={busy || saved} className="space-y-3 text-sm">
            <div role="radiogroup" aria-label="How it is stored" className="grid grid-cols-2 gap-2">
              {([['mirror', VERB_LABELS.mirror], ['filing', VERB_LABELS.copy]] as const).map(([value, verb]) => (
                <label key={value} className={`flex cursor-pointer flex-col gap-1 rounded-lg border p-2.5 ${kind === value ? 'border-primary bg-primary/5' : 'hover:bg-accent/40'}`}>
                  <span className="flex items-center gap-2 font-medium"><input type="radio" name="policy-kind" checked={kind === value} onChange={() => setKind(value)} />{verb.label}</span>
                  <span className="text-xs text-muted-foreground">{verb.hint}</span>
                </label>
              ))}
            </div>
            <div>
              <label className="block text-xs text-muted-foreground" htmlFor="policy-description">Name (optional)</label>
              <input id="policy-description" className="mt-1 w-full rounded-md border bg-background p-2" value={description} onChange={e => setDescription(e.target.value)} placeholder="e.g. Accounting archive" />
            </div>
            <label className="flex items-start gap-2"><input type="checkbox" checked={recursive} onChange={e => setRecursive(e.target.checked)} className="mt-1" />Include sub-folders</label>
            <div>
              <label className="block text-xs text-muted-foreground" htmlFor="policy-filter">Which files</label>
              <select id="policy-filter" className="mt-1 w-full rounded-md border bg-background p-2" value={filterKind} onChange={e => setFilterKind(e.target.value as FilterKind)}>
                <option value="files">All files</option>
                <option value="images">Images only</option>
                <option value="custom">By type or name…</option>
              </select>
              {filterKind === 'custom' && (
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <input aria-label="MIME type" className="rounded-md border bg-background p-2" value={mime} onChange={e => setMime(e.target.value)} placeholder="image/*" />
                  <input aria-label="Filename glob" className="rounded-md border bg-background p-2" value={filename} onChange={e => setFilename(e.target.value)} placeholder="img*" />
                </div>
              )}
            </div>
          </fieldset>

          <div className="space-y-2">
            <h3 className="text-sm font-medium">is stored in</h3>
            {backends === null && <p className="text-xs text-muted-foreground">Loading backends…</p>}
            {backends !== null && !candidates.length && <p className="text-xs text-destructive">No writable backend available. Add a folder or drive under Files &amp; storage first.</p>}
            {targets.map((target, index) => {
              const backend = backendByName.get(target.backend)
              const dirs = kind === 'mirror' && !!backend && keepsFolders(backend.address)
              return (
                <fieldset key={index} disabled={busy || saved} className="space-y-2 rounded-lg border p-2 text-sm">
                  <div className="flex items-center gap-2">
                    <select aria-label="Backend" className="min-w-0 flex-1 rounded-md border bg-background p-2" value={target.backend} onChange={e => changeBackend(index, e.target.value)}>
                      {!target.backend && <option value="">Choose a backend…</option>}
                      {candidates.map(b => <option key={b.address} value={b.address}>{b.address} ({b.driver})</option>)}
                      {target.backend && !backend && <option value={target.backend}>{target.backend} (unavailable)</option>}
                    </select>
                    <button type="button" aria-label="Remove this backend" onClick={() => setTargets(prev => prev.filter((_, i) => i !== index))} className="p-1 disabled:opacity-40"><X className="h-4 w-4" /></button>
                  </div>
                  <div>
                    <label className="block text-xs text-muted-foreground" htmlFor={`policy-folder-${index}`}>Folder on the backend</label>
                    <input id={`policy-folder-${index}`} className="mt-1 w-full rounded-md border bg-background p-2" value={target.folder} onChange={e => updateTarget(index, { folder: e.target.value })} placeholder="(backend root)" />
                  </div>
                  <label className="flex items-start gap-2"><input type="checkbox" checked={target.recursive} onChange={e => updateTarget(index, { recursive: e.target.checked })} className="mt-1" />Recreate sub-folders there</label>
                  <label className={`flex items-start gap-2 ${dirs ? '' : 'opacity-60'}`} title={dirs ? undefined : 'Empty folders need a mirror on a backend that keeps folders, such as a local folder.'}>
                    <input type="checkbox" checked={dirs && target.recreateDirectories} disabled={!dirs} onChange={e => updateTarget(index, { recreateDirectories: e.target.checked })} className="mt-1" />Create empty folders too
                  </label>
                  <details>
                    <summary className="cursor-pointer text-xs text-muted-foreground">Advanced</summary>
                    <div className="mt-2 space-y-2">
                      {kind === 'filing' && <div>
                        <label className="block text-xs text-muted-foreground" htmlFor={`policy-key-${index}`}>File-name template (optional)</label>
                        <input id={`policy-key-${index}`} className="mt-1 w-full rounded-md border bg-background p-2 font-mono text-xs" value={target.key ?? ''} onChange={e => updateTarget(index, { key: e.target.value })} placeholder="{{YYYY}}{{MM}}{{DD}}_{{basename}}{{ext}}" />
                      </div>}
                      <div>
                        <label className="block text-xs text-muted-foreground" htmlFor={`policy-conflict-${index}`}>On name conflict</label>
                        <select id={`policy-conflict-${index}`} className="mt-1 w-full rounded-md border bg-background p-2" value={target.onConflict ?? 'error'} onChange={e => updateTarget(index, { onConflict: e.target.value as StoragePolicyTarget['onConflict'] })}>
                          <option value="error">Stop with an error</option>
                          <option value="rename">Rename the new file</option>
                          {backend && capabilities[backend.address]?.overwrite && <option value="overwrite">Overwrite (the previous file goes to the backend's Trash)</option>}
                        </select>
                      </div>
                    </div>
                  </details>
                </fieldset>
              )
            })}
            {!saved && <Button variant="outline" size="sm" disabled={busy || !candidates.length} onClick={() => setTargets(addTarget)}><Plus className="mr-1 h-4 w-4" />Add backend…</Button>}
          </div>

          {clashes.map(clash => <p key={clash} className="flex items-start gap-1.5 text-xs text-warning"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{clash}</p>)}
          <p className="text-xs text-muted-foreground">Covers what is in the folder already and what arrives later. Files are copied in the background and stay available here until every backend has them. Settings › Automation › Rules lists the copies still in progress.</p>

          {busy && <p role="status" className="text-sm">{saved ? `Going through what is there… ${processed} documents, ${folders} folders` : 'Saving…'}</p>}
          {done && <p role="status" className="text-sm">Saved. {processed} documents and {folders} folders are queued and copied in the background.</p>}
          {failed > 0 && <p role="alert" className="text-sm text-destructive">{failed} could not be queued. See “Copies in progress” under Settings › Automation › Rules.</p>}
          {error && <p role="alert" className="text-sm text-destructive">{saved ? 'The placement is saved. ' : ''}{error}</p>}
        </div>
        <div className="flex shrink-0 justify-end gap-2 border-t p-3">
          <Button variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
          {done ? <Button onClick={onClose}>Done</Button> : <Button disabled={busy || !canSave} onClick={() => {
            if (saved) return void save()
            try { setError(''); setReview(buildPolicy()) } catch (err) { setError(err instanceof Error ? err.message : 'Check your destinations.') }
          }}>{busy ? 'Working…' : saved ? 'Try again' : 'Preview'}</Button>}
        </div>
      </div>
    </DocumentActionDialog>
  )
}
