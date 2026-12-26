import { useEffect, useMemo, useState } from 'react'
import { backendUploadTarget, type BackendUploadTarget } from '@/lib/backend-upload'
import { useToolbox } from '../use-toolbox'
import {
  DEFAULT_WORKSPACE_TREE_NAME,
  importDocumentsToWorkspacePath,
  listWorkspaceTrees,
  listBackends,
  pasteDocumentsToWorkspacePath,
  treeTypeForName,
} from '@/services/workspace'
import { insertDocumentsToContextById, pasteDocumentsToContext, getContext } from '@/services/context'

export type AddTarget =
  | { mode: 'workspace'; workspaceName: string; path: string; treeName: string; treeType: 'context' | 'directory' }
  | { mode: 'context'; contextId: string }
  | null

// Derives where new documents should be inserted from the current navigation:
// - context mode  -> the active context (inserts at its url path)
// - workspace mode -> the selected tree path (covers plain layers and canvases)
export function useAddTarget(): AddTarget {
  const { state } = useToolbox()
  const {
    addTarget,
    activeContextType,
    activeContextId,
    activeWorkspaceName,
    activeTreeName,
    activeContextPath,
  } = state

  return useMemo<AddTarget>(() => {
    if (addTarget) return addTarget
    if (activeContextType === 'context' && activeContextId) {
      return { mode: 'context', contextId: activeContextId }
    }
    if (activeWorkspaceName && activeContextPath) {
      return {
        mode: 'workspace',
        workspaceName: activeWorkspaceName,
        path: activeContextPath,
        treeName: activeTreeName || DEFAULT_WORKSPACE_TREE_NAME,
        // Best-effort default; submitDocuments resolves the real type so inserts
        // into directory (incl. virtual directory) trees aren't mislabelled.
        // Backend folders use the keyed-object upload API, not document import.
        treeType: treeTypeForName(activeTreeName),
      }
    }
    return null
  }, [addTarget, activeContextType, activeContextId, activeWorkspaceName, activeTreeName, activeContextPath])
}

// Tree lists barely change while an upload batch runs; memoize briefly so a
// 50-file queue inserting per-file doesn't refetch the trees 50 times.
const treeListCache = new Map<string, { at: number; promise: ReturnType<typeof listWorkspaceTrees> }>()
const TREE_LIST_TTL_MS = 15_000

function listWorkspaceTreesCached(workspaceName: string): ReturnType<typeof listWorkspaceTrees> {
  const hit = treeListCache.get(workspaceName)
  if (hit && Date.now() - hit.at < TREE_LIST_TTL_MS) return hit.promise
  const promise = listWorkspaceTrees(workspaceName)
  promise.catch(() => treeListCache.delete(workspaceName))
  treeListCache.set(workspaceName, { at: Date.now(), promise })
  return promise
}

// Fire the list-reload event workspace mode relies on (context mode refreshes
// via socket events). Split out so per-file callers (the upload queue) can
// suppress it per insert and emit once when the batch settles.
export function notifyWorkspaceDocumentsChanged(target: AddTarget): void {
  if (target?.mode !== 'workspace') return
  window.dispatchEvent(
    new CustomEvent('workspace:documents:refresh', {
      detail: { workspaceName: target.workspaceName, treeName: target.treeName, path: target.path },
    }),
  )
}

// Resolve the actual tree type by name so directory / virtual-directory trees
// get treeType:'directory' (the server otherwise builds a context selector and
// throws "Tree is not a context tree").
async function resolveTreeType(target: Extract<NonNullable<AddTarget>, { mode: 'workspace' }>): Promise<'context' | 'directory'> {
  try {
    const trees = await listWorkspaceTreesCached(target.workspaceName)
    const match = trees.find((t) => t?.name === target.treeName || t?.id === target.treeName)
    if (match?.type === 'directory' || match?.type === 'context') return match.type
  } catch {
    /* fall back to the best-effort type from useAddTarget */
  }
  return target.treeType
}

// A document carries its own tags inside metadata.features, so submission is the same
// shape for both targets. Workspace mode additionally fires a refresh event so the
// open list reloads immediately (context mode refreshes via socket events).
// Returns the created document ids — callers linking to additional paths
// (multi-select Save/Link To) reuse the first id instead of re-creating.
export async function submitDocuments(
  target: AddTarget,
  documents: Record<string, unknown>[],
  opts: { refresh?: boolean } = {},
): Promise<number[]> {
  if (!target) throw new Error('No active workspace or context to add to')

  if (target.mode === 'workspace') {
    if (target.treeName === 'backends') throw new Error('Backend folders accept files, not database-only documents')
    const ids = await importDocumentsToWorkspacePath(
      target.workspaceName,
      target.path,
      documents,
      target.treeName,
      await resolveTreeType(target),
    )
    if (ids.length && opts.refresh !== false) {
      notifyWorkspaceDocumentsChanged(target)
    }
    return ids
  }

  return insertDocumentsToContextById(target.contextId, documents)
}

// Blob upload (POST /workspaces/:id/blobs) is workspace-scoped. A context is
// always bound to exactly one workspace+tree+path (Context.js getters
// workspaceName/treeId/path server-side), so context-mode targets resolve to
// that binding here rather than needing their own upload path.
export async function resolveUploadWorkspace(target: AddTarget): Promise<{ workspaceName: string; path: string; treeName: string; treeType: 'context' | 'directory' }> {
  if (!target) throw new Error('No active workspace or context to add to')
  if (target.mode === 'workspace') {
    return { workspaceName: target.workspaceName, path: target.path, treeName: target.treeName, treeType: target.treeType }
  }
  const ctx = await getContext(target.contextId)
  const workspaceName = ctx.workspaceName || ctx.workspaceId
  if (!workspaceName) throw new Error('Context has no bound workspace')
  return { workspaceName, path: ctx.path || '/', treeName: ctx.treeId || DEFAULT_WORKSPACE_TREE_NAME, treeType: 'context' }
}

// Links already-existing document ids into the current target (as opposed to
// submitDocuments, which creates new ones). Context-mode resolves the
// context's own bound path first — same path handlePasteDocuments already
// uses (pages/contexts/[contextId]/index.tsx), so this stays consistent with
// the existing clipboard-paste flow rather than a second, subtly different one.
export async function linkExistingDocuments(target: AddTarget, documentIds: number[]): Promise<boolean> {
  const success = await linkDocuments(target, documentIds)
  if (success) notifyWorkspaceDocumentsChanged(target)
  return success
}

/** linkExistingDocuments without the list reload, for callers that emit one per batch. */
export async function linkDocuments(target: AddTarget, documentIds: number[]): Promise<boolean> {
  if (!target) throw new Error('No active workspace or context to add to')
  if (target.mode === 'workspace') {
    return pasteDocumentsToWorkspacePath(target.workspaceName, target.path, documentIds, target.treeName, await resolveTreeType(target))
  }
  const ctx = await getContext(target.contextId)
  return pasteDocumentsToContext(target.contextId, ctx.path || '/', documentIds)
}

export function describeTarget(target: AddTarget): string {
  if (!target) return 'No destination. Open a workspace path or a context first'
  if (target.mode === 'context') return 'Adds to the current context'
  return `Adds to ${target.path === '/' ? '/' : target.path}`
}

export async function resolveBackendUpload(workspaceName: string, path: string): Promise<BackendUploadTarget> {
  return backendUploadTarget(path, await listBackends(workspaceName))
}

export function useBackendAddTarget(target: AddTarget) {
  const isBackend = target?.mode === 'workspace' && target.treeName === 'backends'
  const workspace = isBackend ? target.workspaceName : ''
  const path = isBackend ? target.path : ''
  const key = `${workspace}\0${path}`
  const [state, setState] = useState<{ key: string; destination?: BackendUploadTarget; error?: string } | null>(null)
  useEffect(() => {
    if (!isBackend) return
    let cancelled = false
    resolveBackendUpload(workspace, path).then(destination => {
      if (!cancelled) setState({ key, destination })
    }).catch(error => {
      if (!cancelled) setState({ key, error: error instanceof Error ? error.message : 'Unable to load backend' })
    })
    return () => { cancelled = true }
  }, [isBackend, workspace, path, key])
  return { isBackend, loading: isBackend && state?.key !== key, destination: state?.key === key ? state.destination : undefined, error: state?.key === key ? state.error : undefined }
}
