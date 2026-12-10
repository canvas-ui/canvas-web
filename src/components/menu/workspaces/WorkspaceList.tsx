import { ContextMenuShell } from '@/components/common/context-menu-shell'
import { canManageWorkspace } from '@/lib/workspace-access'
import { useRuntimeCapabilities } from '@/hooks/useRuntimeCapabilities'
import { workspaceAddress } from '@/lib/workspace-address'
import { useIsMobile } from '@/hooks/use-mobile'
import { useRef, useState } from 'react'
import { Plus, Play, Square, Settings, GripVertical } from 'lucide-react'
import { Icon } from '@iconify/react'
import { cn, isCoarsePointer } from '@/lib/utils'
import { moveItem, persistSequentialOrder, useListReorder } from '@/lib/list-order'
import { visibleAccentColor, onAccentTextClass } from '@/utils/color'
import { useMenu } from '@/components/shell/use-menu'
import { useWorkspaceListData } from '@/hooks/useWorkspaceListData'
import { startWorkspace, stopWorkspace, updateWorkspace } from '@/services/workspace'
import { useToast } from '@/components/ui/use-toast'
import { useNavigate } from 'react-router-dom'
import { LayerIconPicker } from '@/components/menu/shared/LayerIconPicker'
import { DEFAULT_WORKSPACE_ICON, type LayerStyle } from '@/lib/layer-style'
import { recallWorkspacePath, workspaceResumeUrl } from '@/lib/last-path'
import { MenuBackButton } from '@/components/menu/shared/MenuBackButton'
import { CanvasList } from './CanvasList'

function StatusDot({ status }: { status: string }) {
  const color =
    status === 'active' ? 'bg-success' :
    status === 'error' ? 'bg-destructive' :
    'bg-muted-foreground'

  return <span className={cn('inline-block w-2 h-2 rounded-full shrink-0', color)} title={status} />
}

export function WorkspaceList() {
  const [areaMenu, setAreaMenu] = useState<{ x: number; y: number } | null>(null)
  const runtime = useRuntimeCapabilities()
  const { state, selectEntity, openM2, closeM2 } = useMenu()
  const isMobile = useIsMobile()
  const { workspaces, isLoading } = useWorkspaceListData(state.activeSection === 'workspaces')
  const { showToast } = useToast()
  const navigate = useNavigate()
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set())
  const [picker, setPicker] = useState<{ x: number; y: number; name: string } | null>(null)
  const [styleOverrides, setStyleOverrides] = useState<Map<string, LayerStyle>>(new Map())
  const persistTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())

  // Drag-to-reorder: optimistic order shown until the refetched (sorted) list
  // replaces it. Sequential ints are persisted only for rows that moved.
  // The optimistic order is tagged with the list it was derived from, so it is
  // simply ignored (derived during render) once a fresh list arrives.
  const [optimisticOrder, setOptimisticOrder] = useState<{ base: Workspace[]; order: Workspace[] } | null>(null)
  const orderedWorkspaces = optimisticOrder && optimisticOrder.base === workspaces ? optimisticOrder.order : workspaces
  const { rowProps, handleProps, draggingIndex, insertLineClass } = useListReorder((from, to) => {
    const next = moveItem(orderedWorkspaces, from, to)
    setOptimisticOrder({ base: workspaces, order: next })
    persistSequentialOrder(next, (ws, order) => updateWorkspace(workspaceAddress(ws), { order }))
      .then(({ failed }) => {
        window.dispatchEvent(new CustomEvent('workspaces:refresh'))
        if (failed) showToast({ title: 'Partial reorder', description: `${failed} workspace(s) could not be reordered`, variant: 'destructive' })
      })
  })

  const styleFor = (ws: Workspace): LayerStyle =>
    styleOverrides.get(workspaceAddress(ws)) ?? { icon: ws.icon ?? undefined, color: ws.color ?? undefined }

  const handleStyleChange = (name: string, current: LayerStyle, change: LayerStyle) => {
    const next: LayerStyle = { ...current, ...change }
    setStyleOverrides(prev => new Map(prev).set(name, next))
    const timers = persistTimers.current
    const pending = timers.get(name)
    if (pending) clearTimeout(pending)
    timers.set(name, setTimeout(() => {
      timers.delete(name)
      // color is non-nullable server-side; only send it when set.
      const payload: Partial<{ icon: string | null; color: string }> = { icon: next.icon ?? null }
      if (next.color) payload.color = next.color
      updateWorkspace(name, payload)
        .then(() => window.dispatchEvent(new CustomEvent('workspaces:refresh')))
        .catch(err => showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Update failed', variant: 'destructive' }))
    }, 350))
  }

  const handleSelect = (ws: Workspace) => {
    selectEntity(workspaceAddress(ws))
    openM2('detail', workspaceAddress(ws))
    // Resume where the user left this workspace instead of leaving the content
    // sheet on the previous workspace's path. Desktop only: on a phone the
    // navigation would close the M2 drawer that just opened.
    if (!isMobile && recallWorkspacePath(workspaceAddress(ws))) navigate(workspaceResumeUrl(workspaceAddress(ws)))
  }

  const handleStart = async (e: React.MouseEvent, ws: Workspace) => {
    e.stopPropagation()
    setBusyIds(prev => new Set(prev).add(workspaceAddress(ws)))
    try {
      await startWorkspace(workspaceAddress(ws))
      showToast({ title: 'Success', description: `${ws.label || ws.name} started` })
      window.dispatchEvent(new CustomEvent('workspaces:refresh'))
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Start failed', variant: 'destructive' })
    } finally {
      setBusyIds(prev => { const s = new Set(prev); s.delete(workspaceAddress(ws)); return s })
    }
  }

  const handleStop = async (e: React.MouseEvent, ws: Workspace) => {
    e.stopPropagation()
    setBusyIds(prev => new Set(prev).add(workspaceAddress(ws)))
    try {
      await stopWorkspace(workspaceAddress(ws))
      showToast({ title: 'Success', description: `${ws.label || ws.name} stopped` })
      window.dispatchEvent(new CustomEvent('workspaces:refresh'))
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Stop failed', variant: 'destructive' })
    } finally {
      setBusyIds(prev => { const s = new Set(prev); s.delete(workspaceAddress(ws)); return s })
    }
  }

  return (
    <div className="flex flex-col h-full" onContextMenu={event => {
      if (event.defaultPrevented || runtime.local || (event.target as HTMLElement).closest('[data-workspace-row]')) return
      event.preventDefault()
      setAreaMenu({ x: event.clientX, y: event.clientY })
    }}>
      {areaMenu && <ContextMenuShell {...areaMenu} onClose={() => setAreaMenu(null)} className="rounded-md border bg-popover p-1 shadow-elevation-3">
        <button type="button" className="px-3 py-1.5 text-xs hover:bg-accent" onClick={() => { setAreaMenu(null); closeM2(); navigate('/workspaces?create=1') }}>Create workspace…</button>
      </ContextMenuShell>}
      {/* Header */}
      <div className="flex items-center justify-between px-4 h-12 border-b border-border shrink-0">
        <div className="flex min-w-0 items-center"><MenuBackButton /><span className="text-sm font-semibold">Workspaces</span></div>
        {/* Creation is a content-area job — the M2 drawer is too narrow for
            the layout picker and default folders. */}
        {!runtime.local && <button
          type="button"
          onClick={() => { closeM2(); navigate('/workspaces?create=1') }}
          title="Create workspace"
          aria-label="Create workspace"
          className="flex items-center justify-center w-6 h-6 rounded-full bg-foreground text-background hover:opacity-80 transition-opacity"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>}
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto py-2">
        {isLoading && workspaces.length === 0 ? (
          <div className="px-4 py-3 text-xs text-muted-foreground">Loading...</div>
        ) : workspaces.length === 0 ? (
          <div className="px-4 py-3 text-xs text-muted-foreground">No workspaces found</div>
        ) : (
          <div className="space-y-1.5 px-2">
            {orderedWorkspaces.map((ws, index) => {
              const isActive = state.selectedEntityId === workspaceAddress(ws)
              const canManage = canManageWorkspace(ws)
              const isBusy = busyIds.has(workspaceAddress(ws))
              const isInactive = ws.status !== 'active'
              const style = styleFor(ws)
              const accent = visibleAccentColor(style.color)

              return (
                <div
                  key={ws.id || ws.name}
                  data-workspace-row
                  {...rowProps(index)}
                  data-active={isActive || undefined}
                  className={cn(
                    'group relative rounded-(--card-radius) py-2.5 pl-3 pr-7 transition-all shadow-elevation-1',
                    isActive
                      ? 'bg-accent shadow cursor-pointer hover:shadow'
                      : isInactive
                        ? 'bg-card opacity-60 cursor-not-allowed'
                        : 'bg-card hover:bg-accent/50 cursor-pointer hover:shadow',
                    insertLineClass(index, orderedWorkspaces.length),
                    draggingIndex === index && 'opacity-60',
                  )}
                  onClick={() => { if (!isInactive) handleSelect(ws) }}
                >
                  {/* The color strip IS the drag handle — widened from the old
                      6px border into a real touch target with the grip on it. */}
                  <button
                    type="button"
                    {...handleProps(index)}
                    title="Drag to reorder"
                    aria-label="Drag to reorder"
                    className={cn(
                      'absolute inset-y-0 right-0 flex w-4 cursor-grab items-center justify-center rounded-r-(--card-radius) active:cursor-grabbing',
                      !accent && 'bg-muted',
                    )}
                    style={accent ? { backgroundColor: accent } : undefined}
                  >
                    <GripVertical className={cn('h-3.5 w-3.5', onAccentTextClass(accent))} />
                  </button>
                  {/* Top row: label + controls */}
                  <div className="flex items-start gap-2">
                    <button
                      type="button"
                      title={canManage ? 'Change icon' : 'Workspace appearance requires admin access'}
                      // Touch: a plain tap on the logo opens the workspace
                      // like the rest of the row — the icon/color picker is
                      // reached via long-press (contextmenu) so it can't be
                      // triggered accidentally.
                      onClick={(e) => {
                        if (!canManage || isCoarsePointer()) return // bubbles to the row → open workspace
                        e.stopPropagation()
                        setPicker({ x: Math.min(e.clientX, window.innerWidth - 290), y: Math.min(e.clientY, window.innerHeight - 360), name: workspaceAddress(ws) })
                      }}
                      onContextMenu={(e) => {
                        if (!canManage) return
                        e.preventDefault()
                        e.stopPropagation()
                        setPicker({ x: Math.min(e.clientX, window.innerWidth - 290), y: Math.min(e.clientY, window.innerHeight - 360), name: workspaceAddress(ws) })
                      }}
                      className="shrink-0 rounded p-0.5 hover:bg-muted-foreground/10 touch-target"
                    >
                      <Icon
                        icon={style.icon || DEFAULT_WORKSPACE_ICON}
                        width={18}
                        height={18}
                        color={accent}
                        className={cn(!accent && 'text-muted-foreground')}
                      />
                    </button>
                    {/* Left: status + label */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <StatusDot status={ws.status} />
                        <span className="text-sm font-medium truncate">
                          {ws.label || ws.name}
                        </span>
                      </div>
                    </div>

                    {/* Right: controls */}
                    <div className="flex items-center gap-0.5 shrink-0">
                      {ws.status === 'active' ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={(e) => handleStop(e, ws)}
                          className="flex items-center justify-center w-6 h-6 rounded hover:bg-muted-foreground/10 text-muted-foreground disabled:opacity-50 transition-colors"
                          title="Stop"
                        >
                          <Square className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={(e) => handleStart(e, ws)}
                          className="flex items-center justify-center w-6 h-6 rounded hover:bg-muted-foreground/10 text-muted-foreground disabled:opacity-50 transition-colors"
                          title="Start"
                        >
                          <Play className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          // Open the section list in M2 explicitly: the URL sync
                          // keeps a closed M2 closed for the selected workspace.
                          // Mobile stops there, the list is its own step (the
                          // drawer closes on navigation, so jumping straight to
                          // a section would strand the user in one pane).
                          openM2('settings', workspaceAddress(ws))
                          if (!isMobile) navigate(`/workspaces/${workspaceAddress(ws)}/settings/general`)
                        }}
                        className="flex items-center justify-center w-6 h-6 rounded hover:bg-muted-foreground/10 text-muted-foreground transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                        disabled={!canManage}
                        title={canManage ? 'Settings' : 'Workspace settings require admin access'}
                      >
                        <Settings className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Description */}
                  {ws.description && (
                    <div className="text-xs text-muted-foreground truncate mt-0.5 pl-3.5">
                      {ws.description}
                    </div>
                  )}

                  {/* Meta: host + owner */}
                  <div className="flex items-center gap-2 mt-1 pl-3.5">
                    {(ws as Workspace & { host?: string }).host && (
                      <span className="text-[10px] text-muted-foreground truncate">
                        {(ws as Workspace & { host?: string }).host}
                      </span>
                    )}
                    {ws.ownerEmail && (
                      <span className="text-[10px] text-muted-foreground truncate">
                        {ws.ownerEmail}
                      </span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
        <CanvasList active={state.activeSection === 'workspaces'} />
      </div>

      {picker && (() => {
        const ws = workspaces.find(w => workspaceAddress(w) === picker.name)
        if (!ws) return null
        const current = styleFor(ws)
        return (
          <LayerIconPicker
            x={picker.x}
            y={picker.y}
            current={current}
            onChange={(change) => handleStyleChange(picker.name, current, change)}
            onClose={() => setPicker(null)}
          />
        )
      })()}
    </div>
  )
}
