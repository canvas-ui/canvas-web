import { useReaderWidth } from '@/lib/reader-width'
import { DEFAULT_SIDE_PANEL_WIDTH } from '@/lib/panel-size'
import { useRef, type CSSProperties } from 'react'
import { ReaderResizeHandle } from './ReaderResizeHandle'
import { Outlet, useLocation } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { useSideView } from './use-side-view'
import { DocumentSideCard } from './DocumentSideCard'
import { CanvasSidePane } from './CanvasSidePane'
import { useScreen } from '@/lib/screen'
import { isBare, isFullBleed } from './route-chrome'
import { useIsMobile } from '@/hooks/use-mobile'
import { useMobileTreeSwipe } from '@/hooks/use-mobile-tree-swipe'
import { useMenu, sectionFromPath } from './use-menu'
import { useMobileViewSlide } from '@/hooks/use-mobile-view-slide'

// Shared mobile "drawer" treatment — same prominence as the M1/M2 menu panel
// overlay (floating card over a scrim, elevation-8). Spans from left-2 since
// the M0 rail is hidden by default on small screens.
// z-side/z-side-scrim: above the open M0 rail (z-rail) so side card / toolbox
// drawers fully cover the menu on mobile.
const MOBILE_DRAWER =
  'max-md:fixed max-md:left-2 max-md:right-2 max-md:top-2 max-md:bottom-2 max-md:z-side ' +
  'max-md:py-0 max-md:mr-0 max-md:rounded-(--panel-radius) max-md:shadow-elevation-5 max-md:animate-enter-right'
const MOBILE_SCRIM = 'fixed inset-0 z-side-scrim bg-scrim animate-fade-in md:hidden'

export function ContentArea({ joined = false }: { joined?: boolean }) {
  const width = useReaderWidth()
  const { pathname, search } = useLocation()
  const { state: menu, openM2Drawer } = useMenu()
  const mobile = useIsMobile()
  const route = sectionFromPath(pathname)
  const treeSwipe = useMobileTreeSwipe(mobile && !menu.m1Open && !menu.m0Open && route.section === 'workspaces' && !!route.entityId && route.m2View === 'detail', 'right',
    () => openM2Drawer('workspaces', 'detail', route.entityId ? decodeURIComponent(route.entityId) : null))
  const contentRef = useRef<HTMLElement>(null)
  // M0 is an anchor, not another sheet: toggling it must not move the canvas.
  useMobileViewSlide(contentRef, 'content', pathname + search)
  const fullBleed = isFullBleed(pathname)
  const bare = isBare(pathname)
  const { entry, loading, error, close: closeSideView } = useSideView()
  // A canvas that takes the whole screen replaces the page instead of covering
  // it: translucent themes would show the page through it. The page stays
  // mounted (hidden), so it comes back as it was.
  const canvasFull = useScreen().canvas?.region === 'full' && !mobile

  return (
    <div className={cn('relative flex flex-col flex-1 min-w-0', joined && 'w-0', !bare && !joined && 'surface-sheet')}>
      <div className="flex flex-1 min-h-0 gap-shell">
        {/* id + relative: maximized canvas widgets portal in here and fill
            the content area (full viewport is reserved for public shares). */}
        {/* max-md:pb-rail-stack reserves the strip the mobile menu toggle
            floats in (it is `position: fixed`, so it is outside flow and would
            otherwise sit on top of the last row of any list). `rail-stack` is
            the same token the toggle anchors to, so the two cannot drift. */}
        <main
          {...treeSwipe}
          ref={contentRef}
          id="content-area"
          className={cn(
            'relative flex-1 min-h-0 min-w-0 overflow-auto',
            !joined && 'md:min-w-list-floor',
            !fullBleed && !bare && 'p-page max-md:pb-rail-stack',
            canvasFull && 'hidden',
          )}
          aria-hidden={canvasFull || undefined}
        >
          <Outlet />
        </main>
        <CanvasSidePane />
        {/* Side panels sit beside the page on desktop; on mobile there's no
            room for a second column, so they become M1/M2-style drawers. */}
        {(entry || loading || error) && (
          <>
            <div className={MOBILE_SCRIM} onClick={closeSideView} aria-hidden />
            <div data-reader-pane style={{ '--reader-width': `${width ?? DEFAULT_SIDE_PANEL_WIDTH}px` } as CSSProperties} className={cn('relative z-10 flex min-w-0 items-stretch py-2 mr-2 md:w-[var(--reader-width)]', MOBILE_DRAWER)}>
              <ReaderResizeHandle edge="left" />
              <DocumentSideCard key={entry ? `${entry.workspaceId}:${entry.document.id}` : 'loading'} />
            </div>
          </>
        )}
      </div>
    </div>
  )
}
