import { useLayoutMode } from '@/lib/layout-mode'
import { useEffect, useState, useCallback } from 'react'
import { Settings } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { PathPickerField } from '@/components/menu/shared/PathPickerField'
import { Input } from '@/components/ui/input'
import { useToast } from '@/components/ui/use-toast'
import { M2Header } from '@/components/menu/shared/M2Header'
import { DEFAULT_WORKSPACE_ICON } from '@/lib/layer-style'
import { MenuTreeView } from '@/components/menu/shared/MenuTreeView'
import { useMenu } from '@/components/shell/use-menu'
import { useIsMobile } from '@/hooks/use-mobile'
import { useNavigate } from 'react-router-dom'
import { getContext, updateContextUrl, getContextTree } from '@/services/context'
import { useTreeOperations } from '@/hooks/useTreeOperations'
import type { TreeNode } from '@/types/workspace'

export function ContextM2Detail() {
  const { state, closeM2, closeM1, closeM0, openM2 } = useMenu()
  const isMobile = useIsMobile()
  const simplified = useLayoutMode() === 'simplified'
  const navigate = useNavigate()
  const entityId = state.selectedEntityId
  const { showToast } = useToast()

  const [context, setContext] = useState<Context | null>(null)
  const [tree, setTree] = useState<TreeNode | null>(null)
  const [url, setUrl] = useState('')
  const [destinationTree, setDestinationTree] = useState<string | undefined>()
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedPath, setSelectedPath] = useState('/')
  const [pendingPath, setPendingPath] = useState<string | null>(null)
  const [isLoadingTree, setIsLoadingTree] = useState(false)
  const [treeError, setTreeError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  const loadTree = useCallback(async (id: string) => {
    setIsLoadingTree(true)
    try {
      const treeData = await getContextTree(id)
      setTree(treeData)
      setTreeError(null)
    } catch (err) {
      // Keep the (possibly stale) tree if we have one; surface the server's
      // reason under the empty state instead of a bare "No tree available".
      setTreeError(err instanceof Error ? err.message : 'Failed to load the tree')
    } finally {
      setIsLoadingTree(false)
    }
  }, [])

  useEffect(() => {
    if (!entityId) return
    const id = entityId
    let cancelled = false

    async function load() {
      try {
        const ctx = await getContext(id)
        if (cancelled) return
        setContext(ctx)
        setUrl(ctx.url || '')
        setDestinationTree(undefined)
        setSearchQuery('')
        setPendingPath(null)
        setSelectedPath(ctx.path || '/')

        if (simplified) return
        setIsLoadingTree(true)
        try {
          const treeData = await getContextTree(id)
          if (!cancelled) { setTree(treeData); setTreeError(null) }
        } catch (err) {
          if (!cancelled) setTreeError(err instanceof Error ? err.message : 'Failed to load the tree')
        } finally {
          if (!cancelled) setIsLoadingTree(false)
        }
      } catch {
        if (!cancelled) showToast({ title: 'Error', description: 'Failed to load context', variant: 'destructive' })
      }
    }
    void load()
    const refresh = (event: Event) => {
      if ((event as CustomEvent).detail?.contextId === id) void load()
    }
    window.addEventListener('contexts:refresh', refresh)
    return () => { cancelled = true; window.removeEventListener('contexts:refresh', refresh) }
    // showToast is stable (useCallback with no deps in ToastContainer).
  }, [entityId, showToast, simplified])

  const ops = useTreeOperations({
    contextId: entityId ?? undefined,
    onRefresh: () => { if (entityId) loadTree(entityId) },
  })

  // Tree clicks preview the breadcrumb path; Set commits the new binding.
  const handleTreeSelect = (path: string) => {
    setDestinationTree(undefined)
    setPendingPath(path)
    setUrl(context?.workspaceName ? `${context.workspaceName}://${path.replace(/^\//, '')}` : path)
  }

  // Selected but not committed yet — tint the trail amber until Set.
  const isDirtyUrl = context != null && (url.trim() !== (context.url || '') || destinationTree !== undefined)

  const handleSave = async () => {
    if (!entityId) return
    const id = entityId
    setIsSaving(true)
    try {
      await updateContextUrl(id, url, undefined, destinationTree)
      const refreshed = await getContext(id)
      setContext(refreshed)
      setUrl(refreshed.url || '')
      setSelectedPath(refreshed.path || '/')
      setPendingPath(null)
      setDestinationTree(undefined)
      window.dispatchEvent(new CustomEvent('contexts:refresh'))
      // Refetch tree so newly auto-locked layers along the new URL render with the locked tint
      if (!simplified) await loadTree(id)
      showToast({ title: 'Saved', description: 'Context URL updated' })
      // Mobile: the M1/M2 drawer covers the page — setting the URL is the end
      // of the task, so return to the document view underneath.
      if (window.matchMedia('(max-width: 767px)').matches) {
        closeM1()
        closeM0()
      }
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Save failed', variant: 'destructive' })
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="flex flex-col h-full">
      <M2Header
        title={entityId || 'Context'}
        icon={context?.icon || DEFAULT_WORKSPACE_ICON}
        accentColor={context?.color}
        onBack={closeM2}
        action={
          <button
            type="button"
            // Mobile shows the section list as its own step — navigating closes
            // the drawer, so jumping to a section strands the user in General.
            onClick={() => {
              if (!entityId) return
              if (isMobile) openM2('settings', entityId)
              else navigate(`/contexts/${entityId}/settings/general`)
            }}
            className="flex items-center justify-center w-8 h-8 rounded hover:bg-accent/50 text-muted-foreground hover:text-foreground transition-colors"
            title="Settings"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        }
      />

      {/* Context binding: preview the path, then apply it with Set. */}
      <div className="p-3 border-b border-border shrink-0">
        <div className="text-[10px] text-muted-foreground mb-1.5 font-medium uppercase tracking-wide">Context URL</div>
        <div className="flex gap-2">
          <PathPickerField
            presentation="breadcrumbs"
            value={url}
            fixedWorkspaceName={context?.workspaceName}
            pickerTitle="Switch context to…"
            onPickTarget={(path, target) => {
              setUrl(`${target.workspaceName}://${path.replace(/^\/+/, '')}`)
              setDestinationTree(target.treeName)
              setPendingPath(null)
            }}
            onChange={value => {
              setUrl(value)
              setPendingPath(destinationTree ? null : '/' + value.replace(/^.*?:\/\//, '').replace(/^\/+/, ''))
            }}
            disabled={isSaving}
            className="min-w-0 flex-1"
            inputClassName={cn(
              'text-xs transition-colors',
              isDirtyUrl && 'border-warning/60 bg-warning/10',
            )}
            placeholder="workspace://path"
          />
          <Button size="sm" className="h-9 px-2 text-xs shrink-0" onClick={handleSave} disabled={isSaving || !isDirtyUrl}>
            {isSaving ? '…' : 'Set'}
          </Button>
        </div>
      </div>

      {destinationTree && <p className="px-3 py-1 text-xs text-muted-foreground">Destination tree: {destinationTree} · press Set to apply</p>}
      {!simplified && <>
      <div className="px-3 py-2 border-b shrink-0">
        <Input type="search" name="context-tree-filter" autoComplete="off" data-lpignore="true" data-1p-ignore="true" aria-label="Search context tree" placeholder="Search paths…" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="h-7 text-xs" />
      </div>
      <div className="flex-1 overflow-y-auto">
        <div className="text-[10px] text-muted-foreground px-3 pt-2 pb-1 font-medium uppercase tracking-wide shrink-0">
          {context?.workspaceName || 'Workspace'} · {tree?.type === 'directory' ? 'directory' : 'context'} tree
        </div>
        {treeError && !tree && (
          <p className="px-3 pb-1 text-xs text-destructive">{treeError}</p>
        )}
        <MenuTreeView
          root={tree}
          workspaceId={context?.workspaceName}
          searchQuery={searchQuery}
          selectedPath={selectedPath}
          pendingPath={pendingPath}
          onSelect={handleTreeSelect}
          isLoading={isLoadingTree}
          rootLabel={context?.workspaceName}
          {...ops}
        />
      </div>
      </>}
    </div>
  )
}
