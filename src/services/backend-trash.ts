import { api } from '@/lib/api'
import { API_ROUTES } from '@/config/api'
import type { BackendTrashItem } from '@/lib/backend-trash'
import { backendTrashLocation } from '@/lib/backend-trash'
import { invalidateWorkspaceTreeCache, listBackends } from '@/services/workspace'

// The trash routes of a backend sit under its driver (a folder, a bucket, a
// Drive folder), which the trash paths of the tree do not carry.
const drivers = new Map<string, Promise<Map<string, string>>>()
async function driverOf(workspace: string, backend: string): Promise<string> {
  const load = () => {
    const loaded = listBackends(workspace).then(list => new Map(list.map(b => [b.address, b.driver])))
    drivers.set(workspace, loaded)
    loaded.catch(() => drivers.delete(workspace))
    return loaded
  }
  let driver = (await (drivers.get(workspace) ?? load())).get(backend)
  // A backend connected since the list was read.
  if (!driver) driver = (await load()).get(backend)
  if (!driver) throw new Error(`Backend ${backend} is not connected to this workspace`)
  return driver
}

const route = async (workspace: string, backend: string) =>
  `${API_ROUTES.workspaces}/${encodeURIComponent(workspace)}/backends/${encodeURIComponent(await driverOf(workspace, backend))}/${encodeURIComponent(backend)}/trash`

export async function listBackendTrash(workspace: string, backend: string) {
  const items: BackendTrashItem[] = []
  const cursors = new Set<string>()
  let cursor: string | null = null
  let days: number | null = null
  const base = await route(workspace, backend)
  do {
    const query = new URLSearchParams({ limit: '1000', ...(cursor ? { cursor } : {}) })
    const page: { items: BackendTrashItem[]; cursor: string | null; retention: { days: number } | null } = await api.get(`${base}?${query}`)
    items.push(...page.items)
    days = page.retention?.days ?? null
    cursor = page.cursor
    if (cursor && cursors.has(cursor)) throw new Error('Trash listing returned a repeated cursor')
    if (cursor) cursors.add(cursor)
  } while (cursor)
  return { items, days }
}

export interface TrashRestoreResult { id: string; key?: string; ok: boolean; reason?: string; message?: string }

export function restoreBackendTrash(workspace: string, backend: string, ids: string[]) {
  return mutateBackendTrash(workspace, backend, ids, 'restore')
}

export function discardBackendTrash(workspace: string, backend: string, ids: string[]) {
  return mutateBackendTrash(workspace, backend, ids, 'discard')
}

async function mutateBackendTrash(workspace: string, backend: string, ids: string[], action: 'restore' | 'discard') {
  const unique = [...new Set(ids)]
  const results: TrashRestoreResult[] = []
  try {
    const base = await route(workspace, backend)
    for (let offset = 0; offset < unique.length; offset += 100) {
      const page = await api.post<{ results: TrashRestoreResult[] }>(`${base}/${action}`, { ids: unique.slice(offset, offset + 100) })
      results.push(...page.results)
    }
    return results
  } finally {
    invalidateWorkspaceTreeCache(workspace, 'backends')
    window.dispatchEvent(new CustomEvent('workspace:tree:refresh', { detail: { workspaceName: workspace, treeName: 'backends' } }))
    window.dispatchEvent(new CustomEvent('workspace:documents:refresh', { detail: { workspaceName: workspace } }))
    window.dispatchEvent(new CustomEvent('workspace:trash:refresh', { detail: { workspaceName: workspace, backend } }))
  }
}

export async function restoreBackendTrashPath(workspace: string, path: string) {
  const target = backendTrashLocation('backends', path)
  if (!target?.backend) return
  const { items } = await listBackendTrash(workspace, target.backend)
  const selected = items.filter(item => !target.prefix || item.key === target.prefix || item.key.startsWith(`${target.prefix}/`))
    .sort((a, b) => b.deletedAt - a.deletedAt)
  const results = await restoreBackendTrash(workspace, target.backend, selected.map(item => item.id))
  const failed = results.filter(result => !result.ok)
  if (failed.length) throw new Error(`${results.length - failed.length} restored; ${failed.length} remain in Trash. Existing paths were kept.`)
}

export function confirmTrashDiscard(backend: string, items: BackendTrashItem[]): boolean {
  if (!items.length) return false
  const paths = [...new Set(items.map(item => item.key))]
  const preview = paths.slice(0, 5).join('\n') + (paths.length > 5 ? `\n…and ${paths.length - 5} more paths` : '')
  return window.confirm(`Permanently delete ${items.length} Trash item(s) from ${backend}?\n\n${preview}\n\nDeleted folders include all their contents. This cannot be undone. Files currently at the original paths are kept.`)
}

export async function discardBackendTrashPath(workspace: string, path: string) {
  const target = backendTrashLocation('backends', path)
  if (!target?.backend) return
  const { items } = await listBackendTrash(workspace, target.backend)
  const selected = items.filter(item => !target.prefix || item.key === target.prefix || item.key.startsWith(`${target.prefix}/`))
  if (!confirmTrashDiscard(target.backend, selected)) return
  const results = await discardBackendTrash(workspace, target.backend, selected.map(item => item.id))
  const failed = results.filter(result => !result.ok)
  if (failed.length) throw new Error(`${results.length - failed.length} deleted; ${failed.length} remain in Trash. ${failed[0].message || failed[0].reason || 'Please retry.'}`)
}
