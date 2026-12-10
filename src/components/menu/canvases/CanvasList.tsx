import { useCallback, useEffect, useRef, useState } from 'react'
import { LayoutDashboard, Pin } from 'lucide-react'
import { useToast } from '@/components/ui/use-toast'
import { MenuBackButton } from '@/components/menu/shared/MenuBackButton'
import { openCanvasToSide, useScreen } from '@/lib/screen'
import socketService from '@/lib/socket'
import { cn } from '@/lib/utils'
import { listCanvases, placeCanvas, type CanvasSummary } from '@/services/screens'
import { visibleAccentColor } from '@/utils/color'

/**
 * The Canvases menu: every canvas of the user's running workspaces, with the
 * screens showing it. A click opens the canvas beside the page; the pin places
 * it on this screen, where it stays while the trees are navigated.
 */
export function CanvasList() {
  const [canvases, setCanvases] = useState<CanvasSummary[] | null>(null)
  const { screen } = useScreen()
  const { showToast } = useToast()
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
            <li key={`${canvas.workspaceId}:${canvas.id}`} className="group flex items-center gap-1 rounded-md hover:bg-accent/60">
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left"
                title={`${canvas.workspaceName}:${canvas.paths.join(', ')}`}
                onClick={() => openCanvasToSide({ workspace: canvas.workspaceId, workspaceName: canvas.workspaceName, tree: canvas.tree, path: canvas.paths[0], label: canvas.label })}
              >
                {swatch
                  ? <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: swatch }} aria-hidden />
                  : <LayoutDashboard className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{canvas.label || canvas.name}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {canvas.address}
                    {elsewhere.length > 0 && ` · on ${elsewhere.map(shown => shown.screen).join(', ')}`}
                  </span>
                </span>
              </button>
              <button
                type="button"
                disabled={!screen || here}
                onClick={() => pin(canvas)}
                title={here ? 'Pinned on this screen' : !screen ? 'Offline: pinning needs the server' : elsewhere.length ? 'Move here: pin on this screen' : 'Pin on this screen'}
                aria-label={`Pin ${canvas.label || canvas.name} on this screen`}
                className={cn(
                  'mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted-foreground/10 disabled:cursor-default',
                  here ? 'text-primary' : 'opacity-0 focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-100',
                )}
              >
                <Pin className="h-3.5 w-3.5" />
              </button>
            </li>
          )
        })}
      </ul>
      )}
      </div>
    </nav>
  )
}
