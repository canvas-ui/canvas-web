/**
 * The toolbox as its own window (opened from the toolbox header). Renders the
 * toolbox panel alone, on an in-memory router: navigation asked for here
 * (an agent page, a document) happens in the window that opened it.
 */
import { useEffect } from 'react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { MenuProvider } from '@/components/shell/menu-context'
import { DocumentModalProvider } from '@/components/shell/document-modal-context'
import { AgentSessionProvider } from '@/components/agent/agent-session-context'
import { NotificationsProvider } from '@/components/notifications/notifications-context'
import { isAuthenticated } from '@/services/auth'
import { ToolboxProvider } from './toolbox-context'
import { navigateOpener } from './toolbox-window-link'
import { LensFeedProvider } from './lens-feed-context'
import { ToolboxPanel } from './ToolboxPanel'
import { useToolbox } from './use-toolbox'
import type { T1View } from './toolbox-context'

const HOME = '/toolbox'
const VIEWS: Array<Exclude<T1View, null>> = ['apps', 'tools', 'agents', 'notifications', 'feedback']

// Any route other than the toolbox's own goes to the opener; this window stays put.
function ForwardNavigation() {
  const location = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    if (location.pathname === HOME) return
    navigateOpener(`${location.pathname}${location.search}${location.hash}`)
    navigate(HOME, { replace: true })
  }, [location, navigate])
  return null
}

function ToolboxWindowBody({ initialView }: { initialView: Exclude<T1View, null> }) {
  const { state, setView } = useToolbox()
  // The window is the toolbox: it always shows a tab.
  useEffect(() => { if (!state.t1Open) setView(state.t1View ?? initialView) }, [state.t1Open, state.t1View, initialView, setView])
  // The title says which window the toolbox follows.
  useEffect(() => {
    const where = state.activeContextPath && state.activeWorkspaceName ? `${state.activeWorkspaceName}:${state.activeContextPath}` : null
    document.title = where ? `Toolbox · ${where}` : 'Toolbox'
  }, [state.activeWorkspaceName, state.activeContextPath])
  return <ToolboxPanel detached />
}

export function ToolboxWindowApp() {
  const requested = new URLSearchParams(window.location.search).get('view') as Exclude<T1View, null> | null
  const initialView = requested && VIEWS.includes(requested) ? requested : 'apps'
  if (!isAuthenticated()) {
    return <div className="flex h-dvh items-center justify-center p-6 text-sm text-muted-foreground">Sign in to Canvas in the main window, then open the toolbox again.</div>
  }
  return (
    <MemoryRouter initialEntries={[HOME]}>
      <ForwardNavigation />
      <NotificationsProvider>
        <MenuProvider>
          <AgentSessionProvider>
            <ToolboxProvider remote>
              <LensFeedProvider>
                <DocumentModalProvider>
                  <div className="flex h-dvh w-full overflow-hidden surface-desk p-shell">
                    <ToolboxWindowBody initialView={initialView} />
                  </div>
                </DocumentModalProvider>
              </LensFeedProvider>
            </ToolboxProvider>
          </AgentSessionProvider>
        </MenuProvider>
      </NotificationsProvider>
    </MemoryRouter>
  )
}
