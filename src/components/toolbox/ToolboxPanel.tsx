import { useEscapeClose } from '@/hooks/useEscapeClose'
import { useCallback, useEffect, useRef, useState } from 'react'
import { LayoutGrid, SlidersHorizontal, Brain, Bell, Bug, X, Maximize2, Minimize2, AppWindow, type LucideIcon } from 'lucide-react'
import { openToolboxWindow } from './toolbox-window-link'
import { cn } from '@/lib/utils'
import { DEFAULT_SIDE_PANEL_WIDTH } from '@/lib/panel-size'
import { useIsTooNarrowToDock } from '@/hooks/use-mobile'
import { useToolbox } from './use-toolbox'
import { type T1View } from './toolbox-context'
import { HomePanel } from './panels/HomePanel'
import { ToolsPanel } from './panels/ToolsPanel'
import { AgentsPanel } from './panels/AgentsPanel'
import { FeedbackPanel } from './panels/FeedbackPanel'
import { useFeedback } from './panels/use-feedback'
import { NotificationsPanel } from './panels/NotificationsPanel'
import { AgentChatPanel } from './panels/AgentChatPanel'
import { AppsPanel } from './panels/AppsPanel'

const TABS: Array<{ view: Exclude<T1View, null>; icon: LucideIcon; label: string }> = [
  { view: 'apps', icon: LayoutGrid, label: 'Apps' },
  { view: 'tools', icon: SlidersHorizontal, label: 'Filters' },
  { view: 'agents', icon: Brain, label: 'Agents' },
  { view: 'notifications', icon: Bell, label: 'Notifications' },
  { view: 'feedback', icon: Bug, label: 'Feedback' },
]

// Desktop width bounds. The panel is resizable (drag the left edge) and can be
// toggled to fill ~half the screen — roomy enough for the map filter.
const MIN_WIDTH = 340
const WIDTH_KEY = 'toolbox:width'
// The content column keeps this much room whatever the panel is dragged to —
// a saved width from a wide monitor must not squeeze the page to nothing when
// the same profile is opened on a small laptop or a tablet.
const MIN_CONTENT_WIDTH = 360
const RAIL_WIDTH = 48
const clampWidth = (w: number) => {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1600
  const max = Math.max(MIN_WIDTH, Math.min(Math.round(vw * 0.7), vw - RAIL_WIDTH - MIN_CONTENT_WIDTH))
  return Math.max(MIN_WIDTH, Math.min(w, max))
}
const halfScreen = () => (typeof window !== 'undefined' ? Math.round(window.innerWidth / 2) : 720)

// The toolbox as a card — same "paper" chrome as B5Card/DocumentSideCard, so
// it sits inline as a flex sibling of the main content (shrinking it) rather
// than the old fixed dark rail docked outside ContentArea. Resizable + wide
// toggle on desktop; full-bleed on mobile (the parent handles the overlay).
// `detached`: the toolbox is its own window (ToolboxWindowApp) and fills it.
export function ToolboxPanel({ detached = false }: { detached?: boolean }) {
  const { state, setView, closeT1: closeToolbox, closeT2 } = useToolbox()
  const closeT1 = useCallback(() => { if (detached) window.close(); else closeToolbox() }, [detached, closeToolbox])
  // Esc unwinds one layer at a time via the shared overlay stack: the T2
  // agent panel first, then the toolbox itself.
  useEscapeClose(closeT1, state.t1Open && !state.t2Open)
  useEscapeClose(closeT2, state.t2Open)
  const { t1Open, t1View, t2Open, t2AgentId, activeAccentColor } = state
  // Drawer vs docked card: what matters is whether the content column
  // survives docking, not whether this is a phone-shaped viewport.
  const narrow = useIsTooNarrowToDock()
  const asDrawer = narrow && !detached

  const [width, setWidth] = useState<number>(() => {
    const raw = typeof window !== 'undefined' ? Number(localStorage.getItem(WIDTH_KEY)) : NaN
    return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_SIDE_PANEL_WIDTH
  })

  const persistWidth = useCallback((w: number) => {
    setWidth(w)
    try { localStorage.setItem(WIDTH_KEY, String(w)) } catch { /* ignore */ }
  }, [])

  // Drag the left edge to resize (delta inverted — the handle sits on the far
  // side from the content the panel is docked against).
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null)
  const onDragStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    dragRef.current = { startX: e.clientX, startWidth: width }
    const onMove = (ev: MouseEvent) => {
      if (!dragRef.current) return
      const next = clampWidth(dragRef.current.startWidth - (ev.clientX - dragRef.current.startX))
      setWidth(next)
    }
    const onUp = () => {
      dragRef.current = null
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      // Persist the final width (read off the live state via the setter).
      setWidth((w) => { try { localStorage.setItem(WIDTH_KEY, String(w)) } catch { /* ignore */ } return w })
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }, [width])

  const isWide = width >= halfScreen() * 0.9
  const toggleWide = () => persistWidth(isWide ? DEFAULT_SIDE_PANEL_WIDTH : clampWidth(halfScreen()))

  // Keep the width within the viewport when it shrinks.
  useEffect(() => {
    const onResize = () => setWidth((w) => clampWidth(w))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const feedback = useFeedback(t1Open && t1View === 'feedback')
  if (!t1Open || !t1View) return null

  return (
    <>
      {/* Mobile scrim — same treatment as the AddPanel / M1-M2 drawers. */}
      {asDrawer && (
        <div className="fixed inset-0 z-panel-scrim bg-scrim animate-fade-in" onClick={closeT1} aria-hidden />
      )}
    <div
      style={asDrawer || detached ? undefined : { width }}
      className={cn(
        'flex flex-col overflow-hidden rounded-(--panel-radius) border bg-card surface-glass text-foreground',
        // Mobile: full drawer over the scrim. Desktop: a resizable card that sits
        // as the right-most flex sibling (same chrome as the + AddPanel).
        detached
          ? 'relative min-w-0 flex-1'
          : asDrawer
          ? 'fixed bottom-2 left-2 right-2 top-2 z-panel shadow-elevation-5 animate-enter-right'
          : 'relative shrink-0 shadow-elevation-3',
      )}
    >
      {/* Resize handle — desktop only, on the left (content-facing) edge. */}
      {!asDrawer && !detached && (
        <div
          onMouseDown={onDragStart}
          className="absolute left-0 top-0 z-20 h-full w-1.5 cursor-col-resize hover:bg-primary/20"
          title="Drag to resize"
          aria-hidden
        />
      )}

      {/* Top icon area — its bottom border takes the colour of the content being
          filtered (workspace/context accent); default border when none (→ black
          once a global section exists). */}
      <div
        // Always 4px (matches the content header's accent underline); only the
        // colour varies — the content accent when there is one, else the default
        // border colour (e.g. a white/no-accent workspace like Universe).
        // Include the panel's 1px top border in the shared 48px header height.
        className="flex h-[calc(3rem-1px)] shrink-0 items-center justify-between gap-1 border-b-4 px-2"
        style={activeAccentColor ? { borderBottomColor: activeAccentColor } : undefined}
      >
        <div className="flex min-w-0 items-center gap-0.5">
          {TABS.map(({ view, icon: Icon, label }) => (
            <button
              key={view}
              type="button"
              onClick={() => setView(view)}
              aria-label={label}
              aria-pressed={t1View === view}
              title={label}
              className={cn(
                'flex h-10 w-10 min-w-0 items-center justify-center rounded-md transition-colors',
                t1View === view
                  ? 'bg-muted text-foreground'
                  : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
            </button>
          ))}
        </div>
        <div className="flex items-center gap-0.5">
          {!detached && !narrow && (
            <button
              type="button"
              onClick={() => { if (openToolboxWindow(t1View, width)) closeToolbox() }}
              className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground touch-target"
              aria-label="Open toolbox in a separate window"
              title="Open in a separate window"
            >
              <AppWindow className="h-4 w-4" />
            </button>
          )}
          {!asDrawer && !detached && (
            <button
              type="button"
              onClick={toggleWide}
              className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground touch-target"
              aria-label={isWide ? 'Shrink toolbox' : 'Expand toolbox'}
              title={isWide ? 'Shrink toolbox' : 'Expand to half screen'}
            >
              {isWide ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={closeT1}
            className="rounded p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground touch-target"
            aria-label={detached ? 'Close toolbox window' : 'Close toolbox'}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col">
        {/* Hidden (not unmounted, so scroll/filter state survives) under the
            T2 overlay — translucent frosted themes would otherwise show the
            list through the chat panel. */}
        <div className={`flex min-h-0 flex-1 flex-col ${t2Open && t2AgentId ? 'invisible' : ''}`}>
          {t1View === 'home' && <HomePanel />}
          {t1View === 'apps' && <AppsPanel />}
          {t1View === 'tools' && <ToolsPanel />}
          {t1View === 'agents' && <AgentsPanel />}
          {t1View === 'notifications' && <NotificationsPanel />}
          {t1View === 'feedback' && <FeedbackPanel feedback={feedback} />}
        </div>

        {/* T2 — agent chat overlay */}
        {t2Open && t2AgentId && (
          <div className="absolute inset-0 z-10 flex flex-col bg-background">
            <AgentChatPanel agentId={t2AgentId} onClose={closeT2} />
          </div>
        )}
      </div>
    </div>
    </>
  )
}
