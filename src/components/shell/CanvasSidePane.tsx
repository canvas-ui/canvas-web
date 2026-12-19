import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink, LayoutDashboard, Maximize2, Minimize2, Pin, PinOff, X } from 'lucide-react'
import { CanvasGrid } from '@/components/canvas/CanvasGrid'
import { useToast } from '@/components/ui/use-toast'
import { useIsMobile } from '@/hooks/use-mobile'
import { useWorkspaceListData } from '@/hooks/useWorkspaceListData'
import { CANVAS_PANE_MAX, CANVAS_PANE_MIN, setCanvasPaneWidth, useCanvasPaneWidth } from '@/lib/canvas-pane-width'
import { closeSideCanvas, confirmPlacement, setSideCanvasPinned, setSideCanvasRegion, useScreen, type SideCanvas } from '@/lib/screen'
import { dockedPaneLimit } from '@/lib/panel-size'
import { cn } from '@/lib/utils'
import { findTreeNodeByPath, getWorkspaceTreeByName } from '@/services/workspace'
import { watchWorkspaceTreeChanges } from '@/services/workspace-tree-events'
import socketService from '@/lib/socket'
import type { TreeNode } from '@/types/workspace'
import { buildWorkspaceUrl } from '@/utils/url-params'
import { visibleAccentColor } from '@/utils/color'

type Resolved = { state: 'loading' } | { state: 'missing' } | { state: 'ready'; node: TreeNode }

// The pane holds an address, not a snapshot: the canvas is read from the live
// tree and read again whenever the tree changes, so widgets an agent or another
// device sets show up here while the canvas is open.
function useCanvasNode(canvas: SideCanvas): Resolved {
  const key = `${canvas.workspace}\0${canvas.tree}\0${canvas.path}`
  const [loaded, setLoaded] = useState<{ key: string; node: TreeNode | null } | null>(null)

  useEffect(() => {
    let cancelled = false
    const load = () => getWorkspaceTreeByName(canvas.workspace, canvas.tree)
      .then((tree) => {
        const node = findTreeNodeByPath(tree, canvas.path)
        if (!cancelled) setLoaded({ key, node: node?.type === 'canvas' ? node : null })
      })
      .catch(() => { if (!cancelled) setLoaded({ key, node: null }) })
    void load()

    // Tree events reach only subscribers of the workspace channel, and the main
    // view may be showing something else entirely.
    const subscribe = () => socketService.emit('subscribe', { channel: `workspace:${canvas.workspace}` })
    const offConnect = socketService.on('connect', subscribe)
    subscribe()
    const stopWatching = watchWorkspaceTreeChanges(canvas.workspaceName, canvas.workspace)
    const onRefresh = (event: Event) => {
      const name = (event as CustomEvent<{ workspaceName?: string }>).detail?.workspaceName
      if (!name || name === canvas.workspaceName || name === canvas.workspace) void load()
    }
    window.addEventListener('workspace:tree:refresh', onRefresh)
    return () => {
      cancelled = true
      offConnect()
      stopWatching()
      window.removeEventListener('workspace:tree:refresh', onRefresh)
    }
  }, [key, canvas.workspace, canvas.workspaceName, canvas.tree, canvas.path])

  if (!loaded || loaded.key !== key) return { state: 'loading' }
  return loaded.node ? { state: 'ready', node: loaded.node } : { state: 'missing' }
}

function ResizeHandle() {
  const width = useCanvasPaneWidth()
  const drag = useRef<{ x: number; width: number; max: number } | null>(null)
  return (
    <div
      role="separator"
      aria-label="Resize canvas"
      aria-orientation="vertical"
      aria-valuemin={CANVAS_PANE_MIN}
      aria-valuemax={CANVAS_PANE_MAX}
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize; arrow keys adjust width; double-click to reset"
      className="absolute inset-y-0 left-0 z-20 hidden w-2 touch-none cursor-col-resize select-none hover:bg-primary/20 focus-visible:bg-primary/20 focus-visible:outline-none md:block"
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        const pane = event.currentTarget.parentElement!
        drag.current = { x: event.clientX, width: pane.getBoundingClientRect().width, max: Math.max(CANVAS_PANE_MIN, dockedPaneLimit(pane)) }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        if (drag.current) setCanvasPaneWidth(Math.min(drag.current.max, drag.current.width - (event.clientX - drag.current.x)))
      }}
      onPointerUp={(event) => {
        drag.current = null
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
      }}
      onPointerCancel={() => { drag.current = null }}
      onLostPointerCapture={() => { drag.current = null }}
      onDoubleClick={() => setCanvasPaneWidth(null)}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        setCanvasPaneWidth(width + (event.key === 'ArrowLeft' ? 1 : -1) * (event.shiftKey ? 64 : 16))
      }}
    />
  )
}

const HEADER_BUTTON = 'flex h-7 w-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground'

/**
 * The canvas shown beside the page: a preview the user opened to the side, or
 * the canvas placed on this screen (pinned), which stays while the main view
 * navigates and comes back after a reload.
 */
export function CanvasSidePane() {
  const { canvas, screen } = useScreen()
  if (!canvas) return null
  return <Pane key={`${canvas.workspace}\0${canvas.tree}\0${canvas.path}`} canvas={canvas} connected={!!screen} />
}

function Pane({ canvas, connected }: { canvas: SideCanvas; connected: boolean }) {
  const resolved = useCanvasNode(canvas)
  const width = useCanvasPaneWidth()
  const mobile = useIsMobile()
  const { showToast } = useToast()
  const { workspaces } = useWorkspaceListData(true)
  const workspace = workspaces.find(entry => entry.id === canvas.workspace || entry.name === canvas.workspace)
  const workspaceColor = workspace?.color
  const swatch = visibleAccentColor((resolved.state === 'ready' ? resolved.node.color : null) ?? workspace?.color)
  const full = canvas.region === 'full' && !mobile
  const label = (resolved.state === 'ready' ? resolved.node.label : null) || canvas.label || canvas.name

  // Tell the hub what became of the placement once the canvas is on screen.
  useEffect(() => {
    if (!canvas.pinned || resolved.state === 'loading') return
    confirmPlacement(resolved.state === 'missing' ? `Canvas ${canvas.name}@${canvas.workspaceName} was not found at ${canvas.path}` : undefined)
  }, [canvas.pinned, canvas.name, canvas.workspaceName, canvas.path, resolved.state])

  const run = (action: () => Promise<void>) => {
    action().catch(error => showToast({ title: 'Canvas', description: error instanceof Error ? error.message : 'Request failed', variant: 'destructive' }))
  }

  return (
    <>
      <div className="fixed inset-0 z-side-scrim bg-scrim animate-fade-in md:hidden" onClick={() => run(closeSideCanvas)} aria-hidden />
      <aside
        data-side-canvas
        aria-label={`Canvas ${label}`}
        style={{ '--canvas-pane-width': `${width}px` } as CSSProperties}
        className={cn(
          'z-10 flex min-w-0 items-stretch py-2 mr-2',
          full ? 'relative flex-1 px-2' : 'relative md:w-[var(--canvas-pane-width)]',
          'max-md:fixed max-md:left-2 max-md:right-2 max-md:top-2 max-md:bottom-2 max-md:z-side max-md:py-0 max-md:mr-0 max-md:animate-enter-right',
        )}
      >
        {!full && <ResizeHandle />}
        <section
          style={workspaceColor ? { borderLeft: `12px solid ${workspaceColor}` } : undefined}
          className="flex h-full w-full min-w-0 flex-col overflow-hidden rounded-(--card-radius) border bg-card shadow-elevation-2">
          <header className="flex h-[calc(3rem-1px)] shrink-0 items-center gap-2 border-b bg-muted pl-3 pr-2">
            {swatch
              ? <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: swatch }} aria-hidden />
              : <LayoutDashboard className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
            <div className="flex min-w-0 flex-1 items-baseline gap-2">
              <span className="truncate text-sm font-medium">{label}</span>
              <span className="truncate text-xs text-muted-foreground" title={`${canvas.workspaceName}:${canvas.path}`}>{canvas.name}@{canvas.workspaceName}</span>
            </div>
            <button
              type="button"
              className={cn(HEADER_BUTTON, canvas.pinned && 'text-primary')}
              disabled={!connected}
              aria-pressed={canvas.pinned}
              title={!connected ? 'Offline: pinning needs the server' : canvas.pinned ? 'Unpin: show only at this location' : 'Pin: keep this canvas open while you navigate'}
              onClick={() => run(() => setSideCanvasPinned(!canvas.pinned))}
            >
              {canvas.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
            </button>
            <button type="button" className={cn(HEADER_BUTTON, 'max-md:hidden')} title={full ? 'Show beside the page' : 'Use the whole screen'} onClick={() => run(() => setSideCanvasRegion(full ? 'side' : 'full'))}>
              {full ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            <Link to={buildWorkspaceUrl(canvas.workspace, canvas.path, canvas.tree)} className={HEADER_BUTTON} title="Open in the main view">
              <ExternalLink className="h-4 w-4" />
            </Link>
            <button type="button" className={HEADER_BUTTON} title="Close" aria-label="Close canvas" onClick={() => run(closeSideCanvas)}>
              <X className="h-4 w-4" />
            </button>
          </header>
          <div className="min-h-0 flex-1">
            {resolved.state === 'loading' && <div className="flex h-full items-center justify-center text-xs text-muted-foreground" role="status">Loading…</div>}
            {resolved.state === 'missing' && (
              <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center" role="alert">
                <p className="text-sm text-muted-foreground">This canvas is not available.</p>
                <p className="text-xs text-muted-foreground">{canvas.workspaceName}:{canvas.path} may have been renamed, moved or deleted, or its workspace is stopped.</p>
              </div>
            )}
            {resolved.state === 'ready' && (
              <CanvasGrid
                // Remounts on a remote change so the grid never keeps showing widgets that were replaced.
                key={JSON.stringify([resolved.node.id, resolved.node.querySpec ?? null])}
                workspaceId={canvas.workspace}
                treeName={canvas.tree}
                path={canvas.path}
                layerId={resolved.node.id}
                querySpec={resolved.node.querySpec}
                metadata={resolved.node.metadata}
              />
            )}
          </div>
        </section>
      </aside>
    </>
  )
}
