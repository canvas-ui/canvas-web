import { useEffect, useState } from 'react'
import { Loader2, X } from 'lucide-react'
import socketService from '@/lib/socket'
import { useToast } from '@/components/ui/use-toast'
import { getWorkspaceManifest, type ManifestJob } from '@/services/workspace-backups'

interface JobEvent { workspaceId?: string; job?: Partial<ManifestJob> }

// A snapshot seen running for this long is worth showing; a shorter one is not.
const SHOW_AFTER_MS = 1000

/**
 * Progress of a recovery-manifest snapshot, which reads every document in the
 * workspace's own process. Shown once it has been seen running for a second,
 * so the short snapshot of a small workspace never appears. A failed one is
 * reported.
 */
export function ManifestSnapshotIndicator({ workspaceId, workspaceName }: { workspaceId: string; workspaceName: string }) {
  const { showToast } = useToast()
  const [job, setJob] = useState<ManifestJob | null>(null)
  const [dismissed, setDismissed] = useState<string | null>(null)

  useEffect(() => {
    let disposed = false
    let version = 0
    let latest: ManifestJob | null = null
    let shown: string | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    const mine = (event: JobEvent): ManifestJob | null =>
      event?.workspaceId === workspaceId && event.job?.kind === 'manifest' ? event.job as ManifestJob : null
    const hide = () => {
      latest = shown = null
      if (timer) { clearTimeout(timer); timer = null }
      setJob(null)
    }
    const show = (next: ManifestJob) => {
      latest = next
      shown = next.id
      setJob(next)
    }
    const onProgress = (event: JobEvent) => {
      const next = mine(event)
      if (!next) return
      version++
      if (next.status !== 'running') { hide(); return }
      if (shown === next.id) { show(next); return }
      latest = next
      timer ??= setTimeout(() => { timer = null; if (!disposed && latest) show(latest) }, SHOW_AFTER_MS)
    }
    const onFinished = (event: JobEvent) => {
      const next = mine(event)
      if (!next) return
      version++
      hide()
      if (next.status === 'failed') {
        showToast({ title: 'Recovery manifest was not written', description: `${workspaceName}: ${next.error || 'unknown error'}. It is tried again in 15 minutes.`, variant: 'destructive' })
      }
    }
    // What an event missed: a snapshot already running at load, or one that
    // ended while the socket was down. Only the owner can ask; for anyone else
    // the next progress event shows a running one.
    const reconcile = async () => {
      const requested = version
      const running = await getWorkspaceManifest(workspaceId).then(status => status.jobs.find(item => item.status === 'running') ?? null, () => null)
      if (disposed || version !== requested) return
      if (running) show(running)
      else hide()
    }
    void reconcile()
    const offConnect = socketService.on('connect', reconcile)
    socketService.on('job.progress', onProgress)
    socketService.on('job.finished', onFinished)
    return () => {
      disposed = true
      if (timer) clearTimeout(timer)
      offConnect?.()
      socketService.off('job.progress', onProgress)
      socketService.off('job.finished', onFinished)
    }
  }, [workspaceId, workspaceName, showToast])

  if (!job || dismissed === job.id) return null
  const percent = job.total ? Math.min(100, Math.round(job.documents / job.total * 100)) : null
  const uploading = job.phase === 'uploading'
  return (
    <aside aria-label={`Recovery manifest of ${workspaceName}`} className="rounded-lg border bg-popover/95 p-3 text-popover-foreground shadow-lg backdrop-blur">
      <div role="status" className="mb-2 flex items-center gap-2 text-sm font-medium">
        <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
        <span className="min-w-0 flex-1">
          <span className="block">{uploading ? 'Uploading recovery manifest' : 'Writing recovery manifest'}</span>
          <span className="block truncate text-xs font-normal text-muted-foreground" title={workspaceName}>{workspaceName}</span>
        </span>
        <button type="button" aria-label={`Hide manifest progress for ${workspaceName}`} title="Hide progress; writing continues" className="rounded p-1 hover:bg-muted focus-visible:outline focus-visible:outline-2" onClick={() => setDismissed(job.id)}>
          <X aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="truncate">{uploading ? 'To the content stores' : 'Documents'}</span>
        <span className="shrink-0 text-muted-foreground">{job.total === null ? job.documents.toLocaleString() : `${job.documents.toLocaleString()} / ${job.total.toLocaleString()}`}</span>
      </div>
      <div role="progressbar" aria-label="Writing recovery manifest" aria-valuemin={0} aria-valuemax={100} aria-valuenow={uploading ? undefined : percent ?? undefined} className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
        <div className={`h-full rounded-full bg-primary ${uploading || percent === null ? 'animate-pulse' : 'transition-all'}`} style={{ width: uploading ? '100%' : percent === null ? '35%' : `${percent}%` }} />
      </div>
    </aside>
  )
}
