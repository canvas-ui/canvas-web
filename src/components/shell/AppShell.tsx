import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { isBare } from './route-chrome'
import { useIsMobile } from '@/hooks/use-mobile'
import { SplitHost } from './split-host'
import { MenuProvider } from './menu-context'
import { MenuBar, MobileMenuToggle } from './MenuBar'
import { MenuPanelArea } from './MenuPanelArea'
import { ContentArea } from './ContentArea'
import { ScreenHost } from './ScreenHost'
import { ToolboxFab } from './ToolboxFab'
import { UploadTray } from '@/components/toolbox/add/UploadTray'
import { AgentSessionProvider } from '@/components/agent/agent-session-context'
import { ToolboxProvider } from '@/components/toolbox/toolbox-context'
import { AddPanel } from '@/components/toolbox/AddPanel'
import { ToolboxPanel } from '@/components/toolbox/ToolboxPanel'
import { LensFeedProvider } from '@/components/toolbox/lens-feed-context'
import { LensFeedWidget } from '@/components/toolbox/LensFeedWidget'
import { SideViewProvider } from './side-view-context'
import { DocumentModalProvider } from './document-modal-context'
import { useLayoutMode } from '@/lib/layout-mode'
import { CanvasRowProvider } from './strip/canvas-row-context'
import { StripShell } from './strip/StripShell'
import { StoragePolicyHost } from '@/components/workspace/storage-policy-host'
import { useNewWindowShortcut } from '@/hooks/use-new-window-shortcut'

export function AppShell() {
  // Settings > Appearance > Layout. 'strip' is the experimental column strip
  // (components/shell/strip); everything below the providers is swapped, the
  // providers and routes are shared.
  const layout = useLayoutMode()
  const mobile = useIsMobile()
  const { pathname } = useLocation()
  const joined = layout === 'simplified' && !mobile && !isBare(pathname)
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  useNewWindowShortcut()
  return (
    <MenuProvider>
      <AgentSessionProvider>
        <ToolboxProvider>
          {/* Above the toolbox on purpose: the Lens camera has to outlive the
              panel that started it (closing the toolbox unmounts that panel,
              and on mobile closing it is the only way to see the results). */}
          <LensFeedProvider>
          <SideViewProvider>
            <ScreenHost canvasPane={layout !== 'strip'} />
            {layout === 'strip' ? (
              <CanvasRowProvider><DocumentModalProvider><StripShell /></DocumentModalProvider></CanvasRowProvider>
            ) : (<DocumentModalProvider>
            {/* h-viewport (not h-screen) so the shell tracks the real visible height
                when mobile browser chrome expands/collapses */}
            <div className={joined
              ? 'flex h-viewport w-full overflow-hidden surface-desk gap-3 p-3 pl-1'
              : 'flex h-viewport w-full overflow-hidden surface-desk gap-shell p-shell'}>
              <MenuBar simplified={layout === 'simplified'} />
              <SplitHost.Provider value={joined ? host : null}>
                <div className={joined ? 'desk-sheet surface-sheet flex min-w-0 flex-auto' : 'contents'}>
                  <MenuPanelArea joined={joined} />
                  <ContentArea joined={joined} />
                </div>
                {joined && <div ref={setHost} className="desk-sheet surface-sheet flex min-w-0 flex-1 empty:hidden" />}
              </SplitHost.Provider>
              {/* Slim creation panel — opens beside the main content (workspace or context) */}
              <AddPanel />
              {/* Toolbox (Filters/Agents/Notifications) — its own card, pinned as the
                  last sibling so it is ALWAYS the right-most element on screen. */}
              <ToolboxPanel />
            </div>
            {/* Desktop-only FAB — on mobile the toolbox entry lives in the M0
                rail, toggled by the bottom-left menu button */}
            <ToolboxFab />
            <MobileMenuToggle />
            {/* A running feed with no panel showing it collapses to here. */}
            <LensFeedWidget />
            </DocumentModalProvider>)}
          </SideViewProvider>
          <UploadTray />
          <StoragePolicyHost />
          </LensFeedProvider>
        </ToolboxProvider>
      </AgentSessionProvider>
    </MenuProvider>
  )
}
