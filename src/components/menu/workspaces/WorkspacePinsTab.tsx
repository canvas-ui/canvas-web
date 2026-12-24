/**
 * WorkspacePinsTab — the M2 "Pins" tab: the workspace's pinned tree paths
 * (task containers) and documents as prominent tiles. A folder tile shows the
 * folder label over the full tree path, with the layer's own color and icon
 * when present; a document tile shows its title over its schema and id.
 * Tiles are drag-sortable; the order is the workspace's (server-persisted).
 */
import { useState } from 'react'
import { Icon } from '@iconify/react'
import { ChevronRight, Pin, GripVertical, PinOff, FolderTree, Lock, AlertTriangle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { DEFAULT_FOLDER_ICON, DEFAULT_CANVAS_ICON } from '@/lib/layer-style'
import { visibleAccentColor } from '@/utils/color'
import { isDocumentPin, type WorkspacePin, type WorkspacePathPin } from '@/services/workspace'
import { matchesSearch } from '@/lib/search-text'
import { schemaIcon } from '@/lib/schema-meta'

interface WorkspacePinsTabProps {
  compact?: boolean
  pins: WorkspacePin[]
  isLoading: boolean
  searchQuery?: string
  /** Whether a pin is what the page currently shows. */
  isActive: (pin: WorkspacePin) => boolean
  onOpen: (pin: WorkspacePin) => void
  onShowInTree: (pin: WorkspacePathPin) => void
  onUnpin: (pin: WorkspacePin) => Promise<void>
  /** Move pin `id` before `beforeId` (null = to the end). */
  onMove: (id: string, beforeId: string | null) => Promise<void>
}

const PIN_DRAG_TYPE = 'application/x-canvas-workspace-pin'

// What a tile shows; folder and document pins differ only here.
function pinView(pin: WorkspacePin) {
  if (isDocumentPin(pin)) {
    const kind = pin.schema?.split('/').pop() || 'document'
    return {
      title: pin.label || pin.name || `#${pin.document}`,
      subtitle: `${kind} · #${pin.document}`,
      description: pin.url ?? null,
      accent: undefined,
      DocIcon: schemaIcon(pin.schema || ''),
      icon: null,
      isCanvas: false,
      locked: false,
      missing: 'Document no longer exists',
      tooltip: `Open document #${pin.document}`,
    }
  }
  return {
    title: pin.label || pin.name || pin.path.split('/').pop(),
    subtitle: `${pin.tree}:${pin.path}`,
    description: pin.description ?? null,
    accent: visibleAccentColor(pin.color),
    DocIcon: null,
    icon: pin.icon || (pin.type === 'canvas' ? DEFAULT_CANVAS_ICON : DEFAULT_FOLDER_ICON),
    isCanvas: pin.type === 'canvas',
    locked: !!pin.locked,
    missing: 'Folder no longer exists',
    tooltip: `Open ${pin.tree}:${pin.path}`,
  }
}

export function WorkspacePinsTab({ compact = false, pins, isLoading, searchQuery = '', isActive: isPinActive, onOpen, onShowInTree, onUnpin, onMove }: WorkspacePinsTabProps) {
  const [collapsed, setCollapsed] = useState(false)
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<{ id: string | null; before: boolean } | null>(null)

  const searching = searchQuery.trim() !== ''
  const visible = pins.filter(p => { const v = pinView(p); return matchesSearch(searchQuery, v.title, v.subtitle, v.description) })

  const endDrag = () => { setDragId(null); setDropTarget(null) }

  const handleDrop = async () => {
    const target = dropTarget
    const id = dragId
    endDrag()
    if (!id || !target || target.id === id) return
    // "after X" == "before the pin following X" (null = end).
    let beforeId: string | null = target.id
    if (target.id && !target.before) {
      const idx = pins.findIndex(p => p.id === target.id)
      beforeId = pins[idx + 1]?.id ?? null
    }
    if (beforeId === id) return
    try { await onMove(id, beforeId) } catch (err) { alert(err instanceof Error ? err.message : String(err)) }
  }

  if (compact && !visible.length) return null
  if (isLoading && !pins.length) return <div className="px-3 py-3 text-xs text-muted-foreground">Loading pins…</div>
  if (!pins.length) {
    return (
      <div className="px-3 py-6 text-xs text-muted-foreground text-center space-y-1">
        <p>Nothing pinned yet.</p>
        <p className="text-muted-foreground/70">Right-click a folder in a tree, or a document in a list, and choose <span className="font-medium">Pin</span>.</p>
      </div>
    )
  }
  if (!visible.length) return <div className="px-3 py-3 text-xs text-muted-foreground">No pins match “{searchQuery}”</div>

  const rows = (
    <div
      className={compact ? 'flex flex-col' : 'p-2 flex flex-col gap-2'}
      // Dropping on the padding below the last tile appends.
      onDragOver={e => { if (dragId) { e.preventDefault(); e.dataTransfer.dropEffect = 'move' } }}
      onDrop={e => { e.preventDefault(); if (dragId && !dropTarget) setDropTarget({ id: null, before: false }); void handleDrop() }}
    >
      {visible.map(pin => {
        const unresolved = pin.resolvable === false
        const view = pinView(pin)
        const accent = view.accent
        const isActive = isPinActive(pin)
        const isDropBefore = dropTarget?.id === pin.id && dropTarget.before
        const isDropAfter = dropTarget?.id === pin.id && !dropTarget.before
        return (
          <div
            key={pin.id}
            role="button"
            tabIndex={0}
            data-active={isActive || undefined}
            draggable={!searching}
            onDragStart={e => {
              e.dataTransfer.setData(PIN_DRAG_TYPE, pin.id)
              e.dataTransfer.setData('text/plain', view.subtitle)
              e.dataTransfer.effectAllowed = 'move'
              setDragId(pin.id)
            }}
            onDragEnd={endDrag}
            onDragOver={e => {
              if (!dragId || dragId === pin.id) return
              e.preventDefault()
              e.stopPropagation()
              e.dataTransfer.dropEffect = 'move'
              const rect = e.currentTarget.getBoundingClientRect()
              const before = e.clientY < rect.top + rect.height / 2
              setDropTarget(prev => (prev?.id === pin.id && prev.before === before ? prev : { id: pin.id, before }))
            }}
            onDrop={e => { e.preventDefault(); e.stopPropagation(); void handleDrop() }}
            onClick={() => { if (!unresolved) onOpen(pin) }}
            onKeyDown={e => { if (e.target !== e.currentTarget) return; if ((e.key === 'Enter' || e.key === ' ') && !unresolved) { e.preventDefault(); onOpen(pin) } }}
            title={unresolved ? `${view.subtitle}: ${view.missing.toLowerCase()}` : view.tooltip}
            className={cn(
              'group relative flex items-stretch text-left transition-colors',
              compact ? 'min-h-10 items-center' : 'gap-2.5 rounded-(--card-radius) border bg-card shadow-elevation-1',
              unresolved ? 'opacity-70 cursor-default' : 'cursor-pointer hover:bg-accent/40',
              isActive && (compact ? 'z-[2] bg-card shadow-elevation-3' : 'ring-1 ring-primary/60'),
              dragId === pin.id && 'opacity-40',
              isDropBefore && 'border-t-2 border-t-primary',
              isDropAfter && 'border-b-2 border-b-primary',
            )}
            style={{ borderLeft: `5px solid ${accent ?? 'transparent'}` }}
          >
            {/* Icon well — tinted with the layer color when it has one. */}
            <div
              className={cn('flex items-center justify-center shrink-0', compact ? 'w-10' : 'w-12 rounded-l-[5px] self-stretch')}
              style={!compact && accent ? { backgroundColor: `${accent}22` } : undefined}
            >
              {unresolved
                ? <AlertTriangle className="w-5 h-5 text-warning" />
                : view.DocIcon ? <view.DocIcon className="w-5 h-5 text-muted-foreground" />
                : <Icon icon={view.icon!} width={compact ? 17 : 22} height={compact ? 17 : 22} color={accent} className={cn(!accent && (view.isCanvas ? 'text-primary' : 'text-muted-foreground'))} />}
            </div>

            <div className="flex flex-col min-w-0 flex-1 py-2 pr-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className={cn('text-sm leading-tight truncate', !compact && 'font-semibold')}>{view.title}</span>
                {view.locked && <Lock className="w-3 h-3 shrink-0 text-warning" />}
              </div>
              {!compact && <span className="text-[11px] text-muted-foreground truncate leading-tight font-mono mt-0.5">
                {view.subtitle}
              </span>}
              {!compact && view.description && (
                <span className="text-[11px] text-muted-foreground/80 truncate leading-tight mt-1">{view.description}</span>
              )}
              {unresolved && (
                <span className="text-[11px] text-warning leading-tight mt-1">{view.missing}</span>
              )}
            </div>

            <div className="flex flex-col items-center justify-between py-1.5 pr-1.5 shrink-0">
              <div className="flex items-center gap-0.5">
                {!isDocumentPin(pin) && <button
                  type="button"
                  disabled={unresolved}
                  onClick={e => { e.stopPropagation(); onShowInTree(pin) }}
                  title="Show in tree"
                  aria-label="Show in tree"
                  className="flex items-center justify-center w-6 h-6 rounded text-muted-foreground reveal-on-hover focus-visible:opacity-100 hover:bg-accent hover:text-foreground transition-colors disabled:opacity-40 disabled:cursor-default touch-target"
                >
                  <FolderTree className="w-3.5 h-3.5" />
                </button>}
                <button
                  type="button"
                  onClick={async e => {
                    e.stopPropagation()
                    try { await onUnpin(pin) } catch (err) { alert(err instanceof Error ? err.message : String(err)) }
                  }}
                  title="Unpin"
                  aria-label="Unpin"
                  className="flex items-center justify-center w-6 h-6 rounded text-muted-foreground reveal-on-hover hover:bg-destructive/10 hover:text-destructive transition-colors touch-target"
                >
                  <PinOff className="w-3.5 h-3.5" />
                </button>
              </div>
              {!compact && !searching && <GripVertical className="w-3.5 h-3.5 text-muted-foreground/50 cursor-grab active:cursor-grabbing" aria-hidden />}
            </div>
          </div>
        )
      })}
    </div>
  )
  if (!compact) return rows
  const expanded = searching || !collapsed
  return (
    <section aria-label="Pins" className="border-b border-border pb-1">
      <button type="button" aria-expanded={expanded} disabled={searching}
        onClick={() => setCollapsed(value => !value)}
        className="flex min-h-10 w-full items-center gap-2 px-3 text-xs font-medium text-muted-foreground enabled:hover:text-foreground">
        <ChevronRight className={cn('size-4 transition-transform', expanded && 'rotate-90')} />
        <Pin className="size-3.5" /> Pins
        <span className="ml-auto tabular-nums">{visible.length}</span>
      </button>
      {expanded && rows}
    </section>
  )
}
