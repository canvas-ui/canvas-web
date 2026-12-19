import { API_ROUTES } from '@/config/api'
import { api } from '@/lib/api'
import { formatBytes } from '@/services/workspace'
import type { ToastContextType } from '@/components/ui/use-toast'

export type CacheStore = 'workspace:cache' | 'workspace:data'
export type CacheAction = 'collect' | 'verify' | 'cleanup'
export type CacheJob = {
  id: string; store: CacheStore; action: CacheAction
  status: 'queued' | 'running' | 'completed' | 'failed'
  createdAt: string; startedAt: string | null; finishedAt: string | null
  result: {
    reclaimedCount?: number; reclaimedSize?: number; trashedCount?: number; recentCount?: number; scannedCount?: number; failedCount?: number
    verifiedCount?: number; verifiedSize?: number; damaged?: string[]; damagedCount?: number; removedCount?: number; documents?: number[]
  } | null
  error: string | null
}
export type CacheMaintenanceStatus = {
  stores: Array<{ id: CacheStore; label: string; canCollect: boolean; canVerify: boolean; canCleanup: boolean }>
  jobs: CacheJob[]
}
export const CACHE_ACTION_LABELS: Record<CacheAction, string> = {
  collect: 'Remove leftovers', verify: 'Verify integrity', cleanup: 'Deep cleanup',
}
export const isCacheJobActive = (job: CacheJob) => job.status === 'queued' || job.status === 'running'
const endpoint = (workspace: string) => `${API_ROUTES.workspaces}/${encodeURIComponent(workspace)}/cache/maintenance`
export const getCacheMaintenance = (workspace: string) => api.get<CacheMaintenanceStatus>(endpoint(workspace))
export const startCacheMaintenance = (workspace: string, store: CacheStore, action: CacheAction) =>
  api.post<CacheJob>(endpoint(workspace), { store, action, ...(action === 'verify' ? { confirm: true } : {}) })

export function cacheJobSummary(job: CacheJob): string {
  if (job.status === 'failed') return job.error || 'Maintenance failed'
  if (job.status === 'queued') return 'Waiting for active storage operations…'
  if (job.status === 'running') return job.action === 'verify' ? 'Reading and checking stored content…' : job.action === 'cleanup' ? 'Comparing stored blobs with the documents…' : 'Looking for leftovers…'
  const result = job.result || {}
  const count = (n?: number) => (n || 0).toLocaleString()
  if (job.action === 'verify') {
    const damaged = result.damagedCount ?? result.damaged?.length ?? 0
    const verified = `${count(result.verifiedCount)} blobs verified (${formatBytes(result.verifiedSize || 0)})`
    if (!damaged) return `${verified} · none damaged`
    if (job.store !== 'workspace:data') return `${verified} · ${count(damaged)} damaged, removed from the cache`
    const affected = result.documents?.length ? ` · ${count(result.documents.length)} documents lost this copy` : ''
    return `${verified} · ${count(damaged)} damaged: ${count(result.trashedCount)} moved to Trash, ${count(result.removedCount)} deleted${affected}`
  }
  if (job.action === 'cleanup') {
    const waiting = result.recentCount ? ` · ${count(result.recentCount)} newer than a day left for the next run` : ''
    if (!result.reclaimedCount) return `${count(result.scannedCount)} blobs checked · none unused${waiting}`
    return `${count(result.scannedCount)} blobs checked · ${count(result.reclaimedCount)} unused deleted, ${formatBytes(result.reclaimedSize || 0)} freed${waiting}`
  }
  return `${(result.reclaimedCount || 0).toLocaleString()} leftover files removed · ${formatBytes(result.reclaimedSize || 0)} reclaimed`
}

const running = new Map<string, Promise<void>>()
export const CACHE_MAINTENANCE_EVENT = 'workspace:cache-maintenance'

// A notice outlives the settings pane. Reopening the pane reconnects to the
// same server receipt instead of submitting another potentially hours-long job.
export function followCacheMaintenance(showProgress: ToastContextType['showProgress'], workspace: string, initial: CacheJob): Promise<void> {
  const key = JSON.stringify([workspace, initial.id])
  const existing = running.get(key)
  if (existing) return existing
  const task = (async () => {
    const progress = showProgress({ title: CACHE_ACTION_LABELS[initial.action], description: `${initial.store} · ${cacheJobSummary(initial)}` })
    try {
      let job = initial
      while (isCacheJobActive(job)) {
        const status = await getCacheMaintenance(workspace)
        const current = status.jobs.find(item => item.id === initial.id)
        if (!current) throw new Error('Maintenance receipt is no longer available. The server may have restarted; refresh the cache settings.')
        job = current
        window.dispatchEvent(new CustomEvent(CACHE_MAINTENANCE_EVENT, { detail: { workspace, status } }))
        if (!isCacheJobActive(job)) break
        progress.update({ title: CACHE_ACTION_LABELS[job.action], description: `${job.store} · ${cacheJobSummary(job)}` })
        await new Promise(resolve => setTimeout(resolve, 2000))
      }
      if (job.status === 'failed') throw new Error(cacheJobSummary(job))
      progress.done({ title: `${CACHE_ACTION_LABELS[job.action]} complete`, description: `${job.store} · ${cacheJobSummary(job)}` })
    } catch (error) {
      progress.fail({ title: 'Cache maintenance needs attention', description: `${initial.store} · ${error instanceof Error ? error.message : String(error)}`, variant: 'destructive' })
      throw error
    }
  })()
  running.set(key, task)
  void task.finally(() => { if (running.get(key) === task) running.delete(key) }).catch(() => {})
  return task
}

export type ReadCacheSettings = {
  readCacheBytes: number
  backends: Array<{ address: string; label: string; readCache: boolean }>
}
export type ReadCacheChange = { readCacheBytes: number } | { backend: string; readCache: boolean }
const readsEndpoint = (workspace: string) => `${API_ROUTES.workspaces}/${encodeURIComponent(workspace)}/cache/reads`
export const getReadCache = (workspace: string) => api.get<ReadCacheSettings>(readsEndpoint(workspace))
export const updateReadCache = (workspace: string, change: ReadCacheChange) =>
  api.patch<ReadCacheSettings>(readsEndpoint(workspace), change)
