import { useCallback, useEffect, useRef, useState } from 'react'
import { FileText, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/components/ui/use-toast'
import { formatBytes } from '@/services/workspace'
import socketService from '@/lib/socket'
import { getWorkspaceManifest, setWorkspaceManifest, writeWorkspaceManifest, type ManifestSettings, type ManifestStatus } from '@/services/workspace-backups'

const WHY: Record<NonNullable<ManifestStatus['nextSnapshotReason']>, string> = {
  start: 'the workspace started',
  scheduled: 'on schedule',
  journal: 'enough changes have collected',
  reorganised: 'folders were reorganised',
}

// A number that is saved when the field is left or Enter is pressed, so typing "12" does not save "1" first.
// Give it its value as `key`, so a value that changes elsewhere replaces what was typed.
function NumberField({ label, value, min, max, disabled, onCommit }: {
  label: string; value: number; min: number; max: number; disabled?: boolean; onCommit: (value: number) => void
}) {
  const [draft, setDraft] = useState(String(value))
  const commit = () => {
    const next = Number(draft)
    if (draft.trim() === '' || !Number.isFinite(next) || next < min || next > max) { setDraft(String(value)); return }
    if (next !== value) onCommit(next)
  }
  return <Input type="number" aria-label={label} min={min} max={max} className="h-8 w-20" value={draft} disabled={disabled}
    onChange={event => setDraft(event.target.value)} onBlur={commit}
    onKeyDown={event => { if (event.key === 'Enter') (event.target as HTMLInputElement).blur() }} />
}

export function WorkspaceManifestPanel({ workspaceId, workspaceUuid }: { workspaceId: string; workspaceUuid?: string }) {
  const { showToast } = useToast()
  const [status, setStatus] = useState<ManifestStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const [saving, setSaving] = useState(false)
  // What a number field goes back to when its trigger is turned on again.
  const [hours, setHours] = useState(24)
  const [megabytes, setMegabytes] = useState(64)
  const mounted = useRef(false)
  const show = useCallback((next: ManifestStatus) => {
    if (!mounted.current) return
    setStatus(next); setError(null)
    if (next.intervalHours !== null) setHours(next.intervalHours)
    if (next.journalLimitMb !== null) setMegabytes(next.journalLimitMb)
  }, [])
  const refresh = useCallback(() => getWorkspaceManifest(workspaceId).then(show).catch(cause => {
    if (mounted.current) setError(cause instanceof Error ? cause.message : String(cause))
  }), [workspaceId, show])
  useEffect(() => {
    mounted.current = true
    void refresh()
    return () => { mounted.current = false }
  }, [refresh])
  // A snapshot also starts on its own, when one of the triggers below asks for it.
  // Its events come on the workspace's channel, which this page follows for as long as the panel is shown.
  useEffect(() => {
    if (!workspaceUuid) return
    const channel = `workspace:${workspaceUuid}`
    const subscribe = () => socketService.emit('subscribe', { channel })
    const offConnect = socketService.on('connect', subscribe)
    subscribe()
    const onJob = (event: { workspaceId?: string; job?: { kind?: string } }) => {
      if (event?.job?.kind === 'manifest' && event.workspaceId === workspaceUuid) void refresh()
    }
    const offs = ['job.started', 'job.finished'].map(name => socketService.on(name, onJob))
    return () => {
      offConnect()
      offs.forEach(off => off())
      socketService.emit('unsubscribe', { channel })
    }
  }, [workspaceUuid, refresh])
  const writing = starting || status?.jobs[0]?.status === 'running'
  // A snapshot of a large workspace takes minutes: follow it until it ends.
  useEffect(() => {
    if (!writing) return
    const timer = setInterval(() => void refresh(), 1500)
    return () => clearInterval(timer)
  }, [writing, refresh])
  const write = async () => {
    setStarting(true)
    try { await writeWorkspaceManifest(workspaceId); await refresh() }
    catch (cause) { showToast({ title: 'Manifest snapshot did not start', description: cause instanceof Error ? cause.message : String(cause), variant: 'destructive' }) }
    finally { if (mounted.current) setStarting(false) }
  }
  const save = async (settings: Partial<ManifestSettings>) => {
    setSaving(true)
    try { show(await setWorkspaceManifest(workspaceId, settings)) }
    catch (cause) { showToast({ title: 'Manifest setting was not saved', description: cause instanceof Error ? cause.message : String(cause), variant: 'destructive' }) }
    finally { if (mounted.current) setSaving(false) }
  }
  const latest = status?.snapshots[0]
  const job = status?.jobs[0]
  const onRequest = status && !status.onStart && status.intervalHours === null && status.journalLimitMb === null && !status.whenStale
  return <section className="min-w-0 space-y-3 rounded border p-4">
    <div className="flex flex-wrap items-center gap-3">
      <FileText className="h-5 w-5 text-muted-foreground" />
      <h2 className="font-semibold">Recovery manifest</h2>
      <Button variant="outline" size="sm" className="ml-auto" disabled={writing || !status?.enabled} onClick={() => void write()}>
        {writing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FileText className="mr-2 h-4 w-4" />}Write now
      </Button>
    </div>
    <p className="text-sm text-muted-foreground">A plain-text list of every document with its name, checksum and folders, kept beside the files of this workspace’s content store together with a script that restores them without Canvas.</p>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {status && <div className="flex items-center gap-2 text-sm">
      <Switch label="Keep a recovery manifest" checked={status.enabled} disabled={saving} onClick={() => void save({ enabled: !status.enabled })} />
      <span>Keep a recovery manifest</span>
    </div>}
    {status && !status.enabled && <p className="text-xs text-muted-foreground">Nothing is recorded. If the database is lost, the files in the content store have no names or folders.</p>}
    {status?.enabled && <fieldset className="space-y-2 text-sm" disabled={saving}>
      <legend className="mb-1 font-medium">Write the full list</legend>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={status.onStart} onChange={event => void save({ onStart: event.target.checked })} />
        A minute after the workspace starts
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input id="manifest-interval" type="checkbox" checked={status.intervalHours !== null} onChange={event => void save({ intervalHours: event.target.checked ? hours : null })} />
        <label htmlFor="manifest-interval">Every</label>
        <NumberField key={hours} label="Hours between full lists" value={hours} min={1} max={8760} disabled={status.intervalHours === null} onCommit={value => void save({ intervalHours: value })} />
        <span>hours</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input id="manifest-journal" type="checkbox" checked={status.journalLimitMb !== null} onChange={event => void save({ journalLimitMb: event.target.checked ? megabytes : null })} />
        <label htmlFor="manifest-journal">When more than</label>
        <NumberField key={megabytes} label="Megabytes of changes before a full list" value={megabytes} min={1} max={4096} disabled={status.journalLimitMb === null} onCommit={value => void save({ journalLimitMb: value })} />
        <span>MB of changes have collected</span>
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={status.whenStale} onChange={event => void save({ whenStale: event.target.checked })} />
        Ten minutes after folders are moved, renamed or removed
      </label>
      <p className="text-xs text-muted-foreground">{onRequest ? 'Only when you press Write now. ' : ''}Every change is added to the manifest as it happens, whatever is chosen here. A full list reads every document of the workspace.</p>
      <div className="flex flex-wrap items-center gap-2">
        <span>Keep the</span>
        <NumberField key={status.keep} label="Full lists to keep" value={status.keep} min={1} max={365} onCommit={value => void save({ keep: value })} />
        <span>newest full lists</span>
      </div>
    </fieldset>}
    {status?.enabled && !latest && !status.nextSnapshotAt && !writing && <p className="text-sm text-amber-600 dark:text-amber-500">No full list yet. Documents that were here before the manifest was turned on are not in it until you write one.</p>}
    {status?.enabled && latest && status.stale && !status.whenStale && !writing && <p className="text-sm text-amber-600 dark:text-amber-500">Folders were moved or renamed, or the manifest was off, since the latest full list. Write a new one to record where everything is now.</p>}
    {status?.enabled && <dl className="grid gap-x-5 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
      <dt className="text-muted-foreground">Latest full list</dt>
      <dd>{latest ? `${new Date(latest.createdAt).toLocaleString()} · ${formatBytes(latest.size)}` : 'Not written yet'}{status.snapshots.length > 1 ? ` · ${status.snapshots.length} kept` : ''}</dd>
      <dt className="text-muted-foreground">Next full list</dt>
      <dd>{writing ? 'Being written' : status.nextSnapshotAt
        ? `${new Date(status.nextSnapshotAt).toLocaleString()}${status.nextSnapshotReason ? ` · ${WHY[status.nextSnapshotReason]}` : ''}`
        : onRequest ? 'When you press Write now' : 'When one of the conditions above is met'}</dd>
      <dt className="text-muted-foreground">Changes since</dt>
      <dd>{status.journal ? formatBytes(status.journal.size) : 'None'}</dd>
      <dt className="text-muted-foreground">Folder</dt>
      <dd className="min-w-0 break-all font-mono text-xs">{status.directory}</dd>
      {status.stores.map(store => <div key={store.backend} className="contents">
        <dt className="text-muted-foreground">{store.backend}</dt>
        <dd className={store.error ? 'text-destructive' : undefined}>{store.error ? `Not uploaded: ${store.error}` : store.uploadedAt ? `Uploaded ${new Date(store.uploadedAt).toLocaleString()}` : 'Not uploaded yet'}</dd>
      </div>)}
    </dl>}
    {job?.status === 'running' && <p role="status" className="text-sm text-muted-foreground">{job.phase === 'uploading'
      ? 'Uploading the full list to the content stores…'
      : `Writing the full list… ${job.documents.toLocaleString()}${job.total === null ? '' : ` of ${job.total.toLocaleString()}`} documents.`}</p>}
    {job?.status === 'failed' && <p role="alert" className="text-sm text-destructive">{job.error}</p>}
  </section>
}
