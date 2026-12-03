import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { workspacePathUrl } from '@/lib/workspace-path-url'
import { DocumentMaximizeContext } from '@/components/common/document-host'
import { useEscapeClose } from '@/hooks/useEscapeClose'
import { createPortal } from 'react-dom'
import { Link2, RotateCw, Maximize2, Minimize2, X, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useIsMobile } from '@/hooks/use-mobile'
import { useToastHelpers } from '@/hooks/useToastHelpers'
import { LinkToCard, type LinkToDestination, type LinkToRelation } from '@/components/menu/shared/LinkToCard'
import { VIRTUAL_TREE_TABS } from '@/components/menu/shared/tree-picker-utils'
import { pasteDocumentsToWorkspacePath, createDocumentRelations } from '@/services/workspace'
import { saveDestinations } from '@/lib/backend-upload'
import { announceRelationsChanged } from '@/lib/relation-events'

export type B5SaveTarget = LinkToDestination

interface B5CardProps {
  title: string
  icon: LucideIcon
  onClose?: () => void
  // Omit entirely to render a view-only card with no Save/"Link To" button
  // (e.g. DocumentSideCard's read-only peek at an existing document).
  // Called once, with the pick the content is saved to. Must return the
  // created/linked document id(s): B5Card files those same ids under every
  // other picked path itself (see handleSelect) rather than saving again.
  onSave?: (target: B5SaveTarget) => Promise<number[]>
  // The card saves files, which a storage backend can take directly: the
  // picker also offers the folders of the backends that accept uploads. A
  // picked one is the `onSave` target; the documents it returns are then
  // filed under the picked tree paths.
  uploadsFiles?: boolean
  navigateAfterSave?: boolean
  canSave?: boolean
  saving?: boolean
  saveProgress?: ReactNode
  successMessage?: string
  lockedWorkspaceName?: string
  // Fills the parent's height instead of the fixed B5 aspect-ratio sizing —
  // e.g. DocumentSideCard, which should match ContentArea's full height
  // rather than look like a floating quick-add card. Orientation toggle
  // (aspect-ratio only makes sense for the fixed-size card) is hidden.
  fillParent?: boolean
  fullWidthContent?: boolean
  maximized?: boolean
  onMaximizedChange?: (maximized: boolean) => void
  /** A strip owns the surface and expansion; this card supplies its single header. */
  frame?: { expanded: boolean; onToggleExpanded: () => void }
  // Id of the document this card is showing, when it already exists — enables
  // the picker's relations tab ("what does this point at") alongside the two
  // path trees. Quick-add cards omit it: nothing exists to relate until Save.
  relationSubjectId?: number
  // A document host can place these actions alongside its detail tabs.
  children: ReactNode | ((actions: ReactNode) => ReactNode)
}

// Material-v2 "paper" — single-purpose B5-aspect card. Lives inline in the
// page flow (a flex item alongside sibling cards, so several can sit side by
// side) rather than a modal — it only portals to a fullscreen overlay while
// explicitly maximized.
export function B5Card({
  title, icon: Icon, onClose, onSave, uploadsFiles = false, navigateAfterSave = false, canSave = false, saving: externalSaving = false, saveProgress, successMessage = 'Saved', lockedWorkspaceName, fillParent = false, fullWidthContent = false, relationSubjectId, frame, children, maximized: controlledMaximized, onMaximizedChange,
}: B5CardProps) {
  const navigate = useNavigate()
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait')
  const [localMaximized, setLocalMaximized] = useState(false)
  const maximized = controlledMaximized ?? localMaximized
  const setMaximized = (value: boolean) => { setLocalMaximized(value); onMaximizedChange?.(value) }
  const [pickerOpen, setPickerOpen] = useState(false)
  const [relationSaving, setRelationSaving] = useState(false)
  const [savePending, setSavePending] = useState(false)
  const saving = externalSaving || savePending
  // Esc unwinds one layer at a time: picker first, then the maximized card.
  useEscapeClose(() => setPickerOpen(false), pickerOpen && !saving)
  useEscapeClose(() => setMaximized(false), maximized && !pickerOpen)
  const pickerRef = useRef<HTMLDivElement>(null)
  const isMobile = useIsMobile()
  const { showSuccessToast, showErrorToast } = useToastHelpers()

  // On small screens the free-floating B5 aspect-ratio sizing wastes space —
  // quick-add cards go full-screen instead (multiple open cards simply stack;
  // closing the top one reveals the previous). Orientation/maximize become
  // meaningless there, so their buttons are hidden below md.
  const mobileFullScreen = isMobile && !fillParent && !maximized

  // Play the creation animation only on the card's first inline appearance —
  // `entered` flips once the entrance finishes, so toggling maximize/restore
  // (which re-mounts the inline card) doesn't replay it. The full-height side
  // card slides in via its own container, so it opts out entirely.
  const [entered, setEntered] = useState(false)
  const animateIn = !fillParent && !maximized && !frame && !entered

  // Scroll the newly-inserted picker into view — it's a real flex sibling
  // (pushes the next card right, doesn't overlap it), which in a long
  // scrollable row can land past the current viewport otherwise.
  useEffect(() => {
    if (pickerOpen) pickerRef.current?.scrollIntoView({ behavior: 'smooth', inline: 'end', block: 'nearest' })
  }, [pickerOpen])

  const handleSelect = async (destinations: LinkToDestination[]) => {
    if (!onSave || saving || !destinations.length) return
    setSavePending(true)
    try {
      const { saveTo, fileUnder } = saveDestinations(destinations)
      const ids = await onSave(saveTo)
      if (fileUnder.length) {
        if (!ids.length) throw new Error(`Saved to ${saveTo.path}, but not indexed there yet, so it could not be filed under ${fileUnder.map((d) => d.path).join(', ')}`)
        await Promise.all(fileUnder.map((d) => pasteDocumentsToWorkspacePath(d.workspaceName, d.path, ids, d.treeName, d.treeType)))
      }
      showSuccessToast(successMessage)
      onClose?.()
      // Land where the documents were filed; a backend folder only when it is the one place they are.
      if (navigateAfterSave) navigate(workspacePathUrl(fileUnder[0] ?? saveTo), { replace: true })
    } catch (err) {
      showErrorToast(err instanceof Error ? err.message : 'Failed to save')
    } finally {
      setSavePending(false)
    }
  }

  // Relations branch of the same picker. Unlike a path link this does not
  // close the card — the new edge shows up in the card's own Synapses tab, so
  // dismissing it would hide the result of the action.
  const handleRelation = async (relation: LinkToRelation) => {
    if (!relationSubjectId || !lockedWorkspaceName || relation.targetIds.length === 0) return
    setRelationSaving(true)
    try {
      await createDocumentRelations(lockedWorkspaceName, relationSubjectId, relation.predicate, relation.targetIds, relation.direction)
      showSuccessToast(`Created ${relation.targetIds.length} relation${relation.targetIds.length !== 1 ? 's' : ''}`)
      announceRelationsChanged()
      setPickerOpen(false)
    } catch (err) {
      showErrorToast(err instanceof Error ? err.message : 'Failed to create relations')
    } finally {
      setRelationSaving(false)
    }
  }

  // The reader host owns its width; fillParent stretches the card inside it.
  // The mobile full-screen card is positioned entirely by classes.
  const cardStyle: CSSProperties | undefined = maximized
    ? (pickerOpen ? { flex: '1 1 auto', minWidth: 0, height: '100%' } : { width: '100%', height: '100%' })
    : fillParent
      ? { height: '100%', flexShrink: 0 }
      : mobileFullScreen
        ? undefined
        : orientation === 'portrait'
          // max-width 100% keeps the B5 aspect card inside the visible cards
          // row on narrow screens (90vw alone ignores the menubar + padding).
          ? { aspectRatio: '0.707 / 1', height: 'calc(var(--viewport-h) * 0.85)', width: 'auto', maxWidth: 'min(90vw, 100%)', flexShrink: 0 }
          : { aspectRatio: '1 / 0.707', width: 'min(90vw, 900px)', maxWidth: '100%', height: 'auto', maxHeight: 'calc(var(--viewport-h) * 0.85)', flexShrink: 0 }

  // Relations are intra-workspace by construction (one edge plane per index),
  // so the tab needs both a subject and a pinned workspace.
  const canRelate = Boolean(relationSubjectId && lockedWorkspaceName)

  const picker = onSave && pickerOpen && (
    <LinkToCard
      onClose={() => setPickerOpen(false)}
      onConfirmAll={handleSelect}
      fixedWorkspaceName={lockedWorkspaceName}
      saving={saving || relationSaving}
      savingContent={saveProgress}
      tabs={[...VIRTUAL_TREE_TABS, ...(uploadsFiles ? ['backends' as const] : []), ...(canRelate ? ['relations' as const] : [])]}
      backendUploads={uploadsFiles}
      title={uploadsFiles ? 'Save to…' : undefined}
      confirmLabel={uploadsFiles ? 'Save' : undefined}
      onConfirmRelation={canRelate ? handleRelation : undefined}
      relationWorkspaceName={lockedWorkspaceName}
      relationExcludeIds={canRelate ? new Set([relationSubjectId!]) : undefined}
      // fillParent hosts (side card) stretch the picker to the full column
      // height instead of the free-floating viewport-card sized card.
      sizeClassName={frame ? 'h-full max-h-full w-full min-w-0 rounded-none border-0 shadow-none' : fillParent ? 'h-full max-h-full w-[min(380px,90vw)] max-md:h-full max-md:w-full max-md:shadow-elevation-5' : undefined}
    />
  )

  const headerActions = (
    <div className="flex shrink-0 items-center gap-1">
      {!fillParent && (
        <button
          type="button"
          onClick={() => setOrientation((o) => (o === 'portrait' ? 'landscape' : 'portrait'))}
          className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground max-md:hidden touch-target"
          aria-label="Toggle orientation"
          title="Toggle orientation"
        >
          <RotateCw className="h-4 w-4" />
        </button>
      )}
      {onSave && (typeof children === 'function' ? (
        <button type="button" onClick={() => setPickerOpen(true)} disabled={!canSave || saving}
          className="flex h-8 w-8 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40 touch-target"
          aria-label={saving ? 'Saving…' : 'Add relations / Link to…'} title="Add relations / Link to…">
          <Link2 className="h-4 w-4" />
        </button>
      ) : (
        <Button size="sm" variant="outline" onClick={() => setPickerOpen(true)} disabled={!canSave || saving}>
          {saving ? 'Saving…' : 'Save / Link to…'}
        </Button>
      ))}
      <button
        type="button"
        onClick={() => frame && !maximized ? frame.onToggleExpanded() : setMaximized(!maximized)}
        className={cn(
          'rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
          typeof children === 'function' && 'flex h-8 w-8 items-center justify-center',
          // Already full-screen on mobile; keep Restore reachable if a
          // desktop-maximized window shrinks below the breakpoint.
          !maximized && !frame && 'max-md:hidden',
        )}
        aria-label={frame && !maximized ? (frame.expanded ? 'Card size' : 'Expand to full width') : maximized ? 'Restore' : 'Maximize'}
        title={frame && !maximized ? (frame.expanded ? 'Card size' : 'Expand to full width') : maximized ? 'Restore' : 'Maximize'}
      >
        {(maximized || frame?.expanded) ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
      </button>
      {onClose && <button
        type="button"
        onClick={onClose}
        disabled={saving}
        className={cn('rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40 touch-target', typeof children === 'function' && 'flex h-8 w-8 items-center justify-center')}
        aria-label="Close"
      >
        <X className="h-4 w-4" />
      </button>}
    </div>
  )

  const card = (
    <div
      style={{ ...(frame && !maximized ? { width: '100%', height: '100%', minWidth: 0 } : cardStyle),
        '--document-reading-width': maximized && !fullWidthContent ? '48rem' : '100%',
      } as CSSProperties & { '--document-reading-width': string }}
      onAnimationEnd={(e) => {
        if (animateIn && e.target === e.currentTarget) setEntered(true)
      }}
      className={cn(
        'flex flex-col overflow-hidden',
        frame && !maximized ? 'strip-document-card' : 'rounded-(--card-radius) border bg-card shadow-elevation-4 transition-[width,height]',
        fillParent && !maximized && !frame && 'w-full',
        mobileFullScreen && 'fixed inset-2 z-40 shadow-elevation-5',
        animateIn && 'animate-card-in',
      )}
    >
      {typeof children !== 'function' && <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b px-4">
        <span className="flex min-w-0 items-center gap-2 truncate text-sm font-medium">
          <Icon className="h-4 w-4 shrink-0" />
          <span className="truncate">{title}</span>
        </span>
        {headerActions}
      </div>}

      <DocumentMaximizeContext.Provider value={{ maximized, toggle: () => setMaximized(!maximized) }}>
        <div className={cn('min-h-0 flex-1 overflow-y-auto', maximized && !fullWidthContent && typeof children !== 'function' && 'mx-auto w-full max-w-3xl')}>{frame && picker ? picker : typeof children === 'function' ? children(headerActions) : children}</div>
      </DocumentMaximizeContext.Provider>
    </div>
  )

  if (maximized) {
    return createPortal(
      <div className="fixed inset-0 z-picker flex items-center justify-center gap-4 bg-scrim p-4 max-md:p-2">
        {card}
        {/* On mobile the picker can't fit beside the card, so it covers it
            for the duration of the pick instead. */}
        {picker && <div className="flex max-md:absolute max-md:inset-2 max-md:z-10">{picker}</div>}
      </div>,
      document.body,
    )
  }

  return (
    // In-flow flex siblings — the picker is a real layout item right after
    // its own card, so it pushes the next card over rather than overlapping
    // it (an absolutely-positioned overlay was tried and looked wrong —
    // covered the next card instead of sitting between the two). On mobile
    // there's no room beside the card, so it becomes an M1/M2-style drawer
    // over a scrim instead.
    <>
      {card}
      {!frame && picker && (
        <>
          <div
            className="fixed inset-0 z-card bg-scrim animate-fade-in md:hidden"
            onClick={() => !saving && setPickerOpen(false)}
            aria-hidden
          />
          <div
            ref={pickerRef}
            // relative md:z-panel: paint above the fixed toolbox FAB (z-50),
            // which otherwise covers the picker's Link button when the card
            // sits near the viewport's bottom-right on wide screens.
            // Keep the trailing gutter inside the scroll target so it remains
            // visible when scrollIntoView brings the picker to the right edge.
            className="relative shrink-0 md:z-panel md:ml-2 md:pr-2 max-md:fixed max-md:bottom-2 max-md:left-2 max-md:right-2 max-md:top-2 max-md:z-card-overlay max-md:animate-fade-in"
          >
            {picker}
          </div>
        </>
      )}
    </>
  )
}
