import { InactiveDivider } from '@/components/menu/shared/InactiveDivider'
import { replaceWorkspaceGroup, workspaceGroups } from '@/lib/workspace-groups'
import { useIsMobile } from '@/hooks/use-mobile'
import { useState } from 'react'
import { Plus, Settings, Link2, GripVertical } from 'lucide-react'
import { Icon } from '@iconify/react'
import { visibleAccentColor, onAccentTextClass } from '@/utils/color'
import { DEFAULT_WORKSPACE_ICON } from '@/lib/layer-style'
import { cn } from '@/lib/utils'
import { useMenu } from '@/components/shell/use-menu'
import { useContextListData } from '@/hooks/useContextListData'
import { updateContext } from '@/services/context'
import { moveItem, persistSequentialOrder, useListReorder } from '@/lib/list-order'
import { useToast } from '@/components/ui/use-toast'
import { useNavigate } from 'react-router-dom'
import { MenuBackButton } from '@/components/menu/shared/MenuBackButton'

export function ContextList() {
  const { state, selectEntity, openM2, closeM2 } = useMenu()
  const isMobile = useIsMobile()
  const { contexts, isLoading } = useContextListData(state.activeSection === 'contexts')
  const { showToast } = useToast()
  const navigate = useNavigate()

  // Drag-to-reorder (own contexts only — shared rows aren't writable and keep
  // their unordered sort-last position). The optimistic order is tagged with
  // the list it was derived from, so it is simply ignored (derived during
  // render) once a fresh list arrives.
  const [optimisticOrder, setOptimisticOrder] = useState<{ base: Context[]; order: Context[] } | null>(null)
  const orderedContexts = optimisticOrder && optimisticOrder.base === contexts ? optimisticOrder.order : contexts
  const isSharedCtx = (ctx: Context & { isShared?: boolean; type?: string }) => ctx.isShared === true || ctx.type === 'shared'
  const { active, inactive } = workspaceGroups(orderedContexts)
  const reorder = (isActive: boolean, rows: Context[], from: number, to: number) => {
    const next = replaceWorkspaceGroup(orderedContexts, isActive, moveItem(rows, from, to))
    setOptimisticOrder({ base: contexts, order: next })
    persistSequentialOrder(next, (ctx, order) =>
      isSharedCtx(ctx) || (ctx.workspaceActive !== false) !== isActive ? Promise.resolve() : updateContext(ctx.id, { order }))
      .then(({ failed }) => {
        window.dispatchEvent(new CustomEvent('contexts:refresh'))
        if (failed) showToast({ title: 'Partial reorder', description: `${failed} context(s) could not be reordered`, variant: 'destructive' })
      })
  }
  const activeDrag = useListReorder((from, to) => reorder(true, active, from, to))
  const inactiveDrag = useListReorder((from, to) => reorder(false, inactive, from, to))

  const handleSelect = (ctx: Context) => {
    selectEntity(ctx.id)
    navigate(`/contexts/${ctx.id}`)
  }

  const renderSection = (rows: Context[], { rowProps, handleProps, draggingIndex, insertLineClass }: ReturnType<typeof useListReorder>) => (
    <div className="space-y-1.5 px-2">
      {rows.map((ctx, index) => {
        const isActive = state.selectedEntityId === ctx.id
        const isShared = isSharedCtx(ctx)
        const isWorkspaceActive = ctx.workspaceActive !== false
        const accent = visibleAccentColor(ctx.color)

        return (
          <div
            key={`${ctx.userId || 'u'}-${ctx.id}`}
            {...rowProps(index)}
            data-active={isActive || undefined}
            className={cn(
              'group relative rounded-(--card-radius) py-2.5 pl-3 pr-7 transition-all shadow-elevation-1',
              isWorkspaceActive
                ? 'cursor-pointer hover:shadow ' + (isActive ? 'bg-accent shadow' : 'bg-card hover:bg-accent/50')
                : 'cursor-not-allowed opacity-50 bg-card',
              insertLineClass(index, rows.length),
              draggingIndex === index && 'opacity-60',
            )}
            onClick={() => isWorkspaceActive && handleSelect(ctx)}
            title={isWorkspaceActive ? undefined : `Workspace "${ctx.workspaceName}" is not active`}
          >
            {/* The color strip IS the drag handle; shared contexts keep
                the strip as a passive color cue (not reorderable). */}
            {isShared ? (
              <div
                className={cn('absolute inset-y-0 right-0 w-4 rounded-r-(--card-radius)', !accent && 'bg-muted')}
                style={accent ? { backgroundColor: accent } : undefined}
              />
            ) : (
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
            )}
            <div className="flex items-start gap-2">
              {/* Icon derived server-side from the bound path's layer, falling back to the workspace style */}
              <Icon
                icon={ctx.icon || DEFAULT_WORKSPACE_ICON}
                width={16}
                height={16}
                color={accent}
                className={cn('mt-0.5 shrink-0', !accent && 'text-muted-foreground')}
              />
              <span className="text-sm font-medium truncate flex-1">{ctx.name || ctx.id}</span>
              {isShared && (
                <span className="rounded-full bg-info/10 px-1.5 py-0.5 text-[9px] text-info shrink-0">
                  Shared
                </span>
              )}
              {isWorkspaceActive && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    selectEntity(ctx.id)
                    openM2('detail', ctx.id)
                  }}
                  className="reveal-on-hover shrink-0 mt-0.5"
                  title="Switch context URL"
                >
                  <Link2 className="w-3.5 h-3.5 text-muted-foreground hover:text-foreground" />
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  // See WorkspaceList — the list is its own step on mobile.
                  openM2('settings', ctx.id)
                  if (!isMobile) navigate(`/contexts/${ctx.id}/settings/general`)
                }}
                className="reveal-on-hover shrink-0 mt-0.5"
                title="Settings"
              >
                <Settings className="w-3.5 h-3.5 text-muted-foreground hover:text-foreground" />
              </button>
            </div>

            {ctx.name && (
              <div className="text-[10px] text-muted-foreground/60 truncate font-mono">
                {ctx.id}
              </div>
            )}
            <div className="text-xs text-muted-foreground truncate mt-0.5">
              {ctx.url || '/'}
            </div>

            {ctx.ownerEmail && (
              <div className="text-[10px] text-muted-foreground truncate mt-0.5">
                {ctx.ownerEmail}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-4 h-12 border-b border-border shrink-0">
        <div className="flex min-w-0 items-center"><MenuBackButton /><span className="text-sm font-semibold">Contexts</span></div>
        {/* Creation is a content-area job — see WorkspaceList. */}
        <button
          type="button"
          onClick={() => { closeM2(); navigate('/contexts?create=1') }}
          title="Create context"
          aria-label="Create context"
          className="flex items-center justify-center w-6 h-6 rounded-full bg-foreground text-background hover:opacity-80 transition-opacity"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto py-2">
        {isLoading && contexts.length === 0 ? (
          <div className="px-4 py-3 text-xs text-muted-foreground">Loading...</div>
        ) : contexts.length === 0 ? (
          <div className="px-4 py-3 text-xs text-muted-foreground">No contexts found</div>
        ) : (
          <>
            {active.length > 0 && renderSection(active, activeDrag)}
            {active.length > 0 && inactive.length > 0 && <InactiveDivider />}
            {inactive.length > 0 && renderSection(inactive, inactiveDrag)}
          </>
        )}
      </div>
    </div>
  )
}
