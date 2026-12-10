import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Eye, LayoutDashboard, Pin } from 'lucide-react'
import { ContextMenuShell } from '@/components/common/context-menu-shell'
import { MenuItem } from '@/components/common/context-menu'
import { useMenu } from '@/components/shell/use-menu'
import { useLongPressContextMenu } from '@/hooks/use-long-press-context-menu'
import { useToast } from '@/components/ui/use-toast'
import { MenuBackButton } from '@/components/menu/shared/MenuBackButton'
import { openCanvasToSide, useScreen } from '@/lib/screen'
import socketService from '@/lib/socket'
import { cn } from '@/lib/utils'
import { listCanvases, placeCanvas, type CanvasSummary } from '@/services/screens'
import { visibleAccentColor } from '@/utils/color'
import { buildWorkspaceUrl } from '@/utils/url-params'

const canvasUrl = (canvas: CanvasSummary) => buildWorkspaceUrl(canvas.workspaceName, canvas.paths[0], canvas.tree)

/**
 * One canvas of the list. A click opens it in the main view, as a canvas in a
 * workspace tree does; the context menu (right click, long press) also opens it
 * to the side or pins it on this screen, where it stays while the trees are
 * navigated.
 */
function CanvasRow({ canvas, swatch, here, elsewhere, canPin, active, onOpen, onOpenToSide, onPin, pinTitle }: {
  canvas: CanvasSummary
  swatch: string | null | undefined
  here: boolean
  elsewhere: string[]
  canPin: boolean
  active: boolean
  onOpen: () => void
  onOpenToSide: () => void
  onPin: () => void
  pinTitle: string
}) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const longPress = useLongPressContextMenu()
  const name = canvas.label || canvas.name
  const ICON = 'h-3 w-3 shrink-0'
  return (
    <li
      {...longPress}
      onContextMenu={(event) => { event.preventDefault(); setMenu({ x: event.clientX, y: event.clientY }) }}
      className={cn('group flex items-center gap-1 rounded-md hover:bg-accent/60', active && 'bg-accent')}
    >
      <div
        role="button"
        tabIndex={0}
        aria-current={active ? 'page' : undefined}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        title={`${canvas.workspaceName}:${canvas.paths.join(', ')}`}
        onClick={onOpen}
        onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen() } }}
      >
        {swatch
          ? <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: swatch }} aria-hidden />
          : <LayoutDashboard className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">{name}</span>
          <span className="block truncate text-[11px] text-muted-foreground">
            {canvas.address}
            {elsewhere.length > 0 && ` · on ${elsewhere.join(', ')}`}
          </span>
        </span>
      </div>
      <button
        type="button"
        disabled={!canPin}
        onClick={onPin}
        title={pinTitle}
        aria-label={`Pin ${name} on this screen`}
        className={cn(
          'mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted-foreground/10 disabled:cursor-default',
          here ? 'text-primary' : 'opacity-0 focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-100',
        )}
      >
        <Pin className="h-3.5 w-3.5" />
      </button>
      {menu && (
        <ContextMenuShell x={menu.x} y={menu.y} onClose={() => setMenu(null)} className="min-w-[12rem] rounded-md border bg-popover p-1 shadow-elevation-3">
          <MenuItem icon={<Eye className={ICON} />} label="Open" onSelect={() => { setMenu(null); onOpen() }} />
          <MenuItem icon={<Eye className={ICON} />} label="Open to the side" onSelect={() => { setMenu(null); onOpenToSide() }} />
          <MenuItem icon={<Pin className={ICON} />} label={here ? 'Pinned on this screen' : 'Pin on this screen'} disabled={!canPin} onSelect={() => { setMenu(null); onPin() }} />
        </ContextMenuShell>
      )}
    </li>
  )
}

/**
 * The Canvases menu: every canvas of the user's running workspaces, with the
 * screens showing it.
 */
export function CanvasList() {
  const [canvases, setCanvases] = useState<CanvasSummary[] | null>(null)
  const { screen } = useScreen()
  const { showToast } = useToast()
  const { navigateFromMenu } = useMenu()
  const location = useLocation()
  const request = useRef<symbol | null>(null)

  const load = useCallback(() => {
    const token = Symbol('canvases')
    request.current = token
    listCanvases()
      .then((list) => { if (request.current === token) setCanvases(list) })
      .catch(() => { if (request.current === token) setCanvases(previous => previous ?? []) })
  }, [])

  // Placements, canvases created or renamed anywhere, and workspaces starting
  // or stopping all change this list.
  useEffect(() => {
    load()
    const refresh = () => load()
    const offScreens = socketService.on('screens.changed', refresh)
    window.addEventListener('workspace:tree:refresh', refresh)
    window.addEventListener('workspaces:refresh', refresh)
    return () => {
      offScreens()
      window.removeEventListener('workspace:tree:refresh', refresh)
      window.removeEventListener('workspaces:refresh', refresh)
    }
  }, [load])

  const pin = (canvas: CanvasSummary) => {
    if (!screen) return
    placeCanvas(screen.id, { workspace: canvas.workspaceId, canvas: canvas.id, tree: canvas.tree })
      .catch(error => showToast({ title: 'Canvas', description: error instanceof Error ? error.message : 'Could not pin the canvas', variant: 'destructive' }))
  }

  return (
    <nav aria-label="Canvases" className="flex h-full flex-col">
      <div className="flex h-12 shrink-0 items-center border-b border-border px-4">
        <MenuBackButton /><span className="text-sm font-semibold">Canvases</span>
      </div>
      <div className="flex-1 overflow-y-auto px-2 py-2">
      {canvases === null ? (
        <div className="px-2 py-3 text-xs text-muted-foreground">Loading...</div>
      ) : canvases.length === 0 ? (
        <div className="px-2 py-3 text-xs text-muted-foreground">No canvases in your running workspaces. Create one with New canvas… in a workspace's folder menu.</div>
      ) : (
      <ul className="space-y-0.5">
        {canvases.map((canvas) => {
          const swatch = visibleAccentColor(canvas.color ?? canvas.workspaceColor)
          const here = canvas.shownOn.some(shown => shown.screen === screen?.address)
          const elsewhere = canvas.shownOn.filter(shown => shown.screen !== screen?.address)
          return (
            <CanvasRow
              key={`${canvas.workspaceId}:${canvas.id}`}
              canvas={canvas}
              swatch={swatch}
              here={here}
              elsewhere={elsewhere.map(shown => shown.screen)}
              canPin={!!screen && !here}
              active={location.pathname === canvasUrl(canvas)}
              onOpen={() => navigateFromMenu(canvasUrl(canvas))}
              onOpenToSide={() => openCanvasToSide({ workspace: canvas.workspaceId, workspaceName: canvas.workspaceName, tree: canvas.tree, path: canvas.paths[0], label: canvas.label })}
              onPin={() => pin(canvas)}
              pinTitle={here ? 'Pinned on this screen' : !screen ? 'Offline: pinning needs the server' : elsewhere.length ? 'Move here: pin on this screen' : 'Pin on this screen'}
            />
          )
        })}
      </ul>
      )}
      </div>
    </nav>
  )
}
