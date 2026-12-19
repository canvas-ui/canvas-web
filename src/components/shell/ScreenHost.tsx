import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { documentSideHash } from '@/lib/document-side-location'
import { createCanvasHistory } from '@/lib/canvas-navigation'
import { confirmPlacement, navigateSidePreview, type SideCanvas, setCommandExecutor, startScreen, useScreen, type IncomingCommand } from '@/lib/screen'
import { buildDocumentUrl } from '@/utils/url-params'

/**
 * Makes this tab a screen of the user's device: registers it with the hub and
 * carries out what the hub sends it. `canvasPane` says whether the layout has
 * the side pane that shows a placed canvas.
 */
export function ScreenHost({ canvasPane }: { canvasPane: boolean }) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { canvas } = useScreen()

  useEffect(() => {
    setCommandExecutor((command: IncomingCommand) => {
      if (command.type !== 'canvas.openDocuments') return { state: 'failed', reason: `This screen does not know the command ${command.type}` }
      const { workspaceId, documentIds } = command.args as { workspaceId: string; documentIds: number[] }
      const [first, second] = documentIds
      const beside = second ? documentSideHash({ workspaceId, documentId: second, section: 'view', maximized: false }) : ''
      navigate(`${buildDocumentUrl(workspaceId, first)}${beside}`)
      return { state: 'executed' }
    })
    startScreen()
    return () => setCommandExecutor(null)
  }, [navigate])

  const lastPath = useRef(pathname)
  const [visit] = useState(() => createCanvasHistory<SideCanvas>())
  useLayoutEffect(() => {
    const from = lastPath.current
    lastPath.current = pathname
    if (from !== pathname && canvasPane) navigateSidePreview(open => visit(from, pathname, open))
  }, [pathname, canvasPane, visit])

  useEffect(() => {
    if (!canvasPane && canvas?.pinned) confirmPlacement('This screen uses the strip layout, which cannot show a placed canvas yet')
  }, [canvasPane, canvas])

  return null
}
