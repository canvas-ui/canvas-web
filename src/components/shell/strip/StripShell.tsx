import { AppsMenu } from '@/components/menu/apps/AppsMenu'
import { MenuResizeHandle } from '../MenuResizeHandle'
import { useReaderWidth } from '@/lib/reader-width'
import { DEFAULT_SIDE_PANEL_WIDTH } from '@/lib/panel-size'
import { ReaderResizeHandle } from '../ReaderResizeHandle'
import { SETTINGS_GROUPS } from '@/lib/settings-catalog'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { isBare, isFullBleed } from '../route-chrome'
import { Outlet, useLocation } from 'react-router-dom'
import { ArrowLeft, Maximize2, Minimize2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { matchesNavModifier, useLayoutNavModifier } from '@/lib/layout-mode'
import { useEscapeClose } from '@/hooks/useEscapeClose'
import { useWorkspaceListData } from '@/hooks/useWorkspaceListData'
import { getDocumentDisplayInfo } from '@/lib/document-display'
import { useIsMobile } from '@/hooks/use-mobile'
import { MenuBar } from '../MenuBar'
import { M2Content } from '../MenuPanelArea'
import { MenuContext, useMenu, type MenuContextValue } from '../use-menu'
import { DocumentSideCard } from '../DocumentSideCard'
import { ContextList } from '@/components/menu/contexts/ContextList'
import { CanvasList } from '@/components/menu/canvases/CanvasList'
import { WorkspaceList } from '@/components/menu/workspaces/WorkspaceList'
import { AgentList } from '@/components/menu/agents/AgentList'
import { AdminMenu } from '@/components/menu/admin/AdminMenu'
import { SettingsMenu } from '@/components/menu/settings/SettingsMenu'
import { AddPanel } from '@/components/toolbox/AddPanel'
import { ToolboxPanel } from '@/components/toolbox/ToolboxPanel'
import { ToolboxFab } from '../ToolboxFab'
import { LensFeedWidget } from '@/components/toolbox/LensFeedWidget'
import { CanvasRouter } from './CanvasRouter'
import { MAIN_COLUMN, useCanvasRow, type CanvasEntry, type CanvasRow } from './use-canvas-row'
import './strip.css'

// EXPERIMENT (Settings > Appearance > Layout: "Canvas strip").
//
// The shell as one horizontal strip of columns on the desk:
//
//   [M0 rail] | [M1 list] [M2 tree] [main canvas] [canvas] [canvas] …
//
// Menus are part of the background (no panel surface); the active workspace
// lifts off it. M2 does not slide over M1 — it appears beside it and the
// strip scrolls to bring it into view; ArrowLeft walks back. Canvases are
// ISO 216 cards (1:√2, height fixed, width follows) that can be expanded to
// the full strip width. ArrowLeft/Right move between columns, a touch swipe
// scrolls the same strip natively (scroll-snap), ArrowUp/Down switch rows
// (one row per opened pin, see canvas-row-context.tsx).

const EDITABLE = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]'

// Snappy focus switch: ease-in-out-expo over a fixed duration, driven by
// hand so the easing is ours (scrollIntoView's "smooth" is the browser's
// slow ease and it also scrolls ancestors vertically — that was the bounce).
const FOCUS_MS = 420
const easeInOutExpo = (t: number): number =>
  t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? Math.pow(2, 20 * t - 10) / 2 : (2 - Math.pow(2, -20 * t + 10)) / 2

function tweenScrollLeft(el: HTMLElement, target: number, onDone?: () => void): () => void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el.scrollLeft = target
    onDone?.()
    return () => {}
  }
  const from = el.scrollLeft
  const delta = target - from
  if (Math.abs(delta) < 1) { onDone?.(); return () => {} }
  // Snap points would fight the tween mid-flight; suspend them until it lands.
  const snap = el.style.scrollSnapType
  el.style.scrollSnapType = 'none'
  const start = performance.now()
  let raf = 0
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / FOCUS_MS)
    el.scrollLeft = from + delta * easeInOutExpo(t)
    if (t < 1) raf = requestAnimationFrame(step)
    else { el.style.scrollSnapType = snap; onDone?.() }
  }
  raf = requestAnimationFrame(step)
  return () => { cancelAnimationFrame(raf); el.style.scrollSnapType = snap }
}

/** scrollLeft that brings `col` fully into the scroller with the least movement. */
function targetScrollLeft(scroller: HTMLElement, col: HTMLElement): number {
  const gap = parseFloat(getComputedStyle(scroller).gap) || 0
  // Rows are transformed, so their children have a different offsetParent.
  // Viewport rectangles put menus and canvases in the same coordinate space.
  const left = col.getBoundingClientRect().left - scroller.getBoundingClientRect().left + scroller.scrollLeft
  const right = left + col.offsetWidth
  const viewL = scroller.scrollLeft
  const viewR = viewL + scroller.clientWidth
  if (left < viewL) return Math.max(0, left - gap)
  if (right > viewR) return right + gap - scroller.clientWidth
  return viewL
}

function M1List({ section }: { section: ReturnType<typeof useMenu>['state']['activeSection'] }) {
  if (section === 'contexts') return <ContextList />
  if (section === 'canvases') return <CanvasList />
  if (section === 'workspaces') return <WorkspaceList />
  if (section === 'agents') return <AgentList />
  if (section === 'admin') return <AdminMenu />
  if (section === 'apps') return <AppsMenu />
  if (section === 'settings') return <SettingsMenu />
  return null
}

function titleOf(entry: CanvasEntry | null, pathname: string, workspaces: Workspace[]): string {
  if (entry?.kind === 'document') return getDocumentDisplayInfo(entry.document).title
  const path = entry?.kind === 'route' ? entry.location : pathname
  const routePath = path.split(/[?#]/)[0]
  if (routePath === '/home') return 'Home'
  if (routePath === '/settings') return 'Settings'
  const setting = SETTINGS_GROUPS.flatMap(group => [...group.items]).find(item => item.path === routePath)
  if (setting) return setting.label
  const segments = routePath.split('/').filter(Boolean)
  if (segments.length === 0) return 'Desk'
  if (segments[0] === 'workspaces' && segments.length === 2) {
    const address = decodeURIComponent(segments[1])
    const workspace = workspaces.find(ws => ws.id === address) ?? workspaces.find(ws => ws.name === address)
    return workspace?.label || workspace?.name || 'Workspace'
  }
  return decodeURIComponent(segments[segments.length - 1])
}

interface CanvasFrameProps {
  id: string
  title: string
  expanded: boolean
  focused: boolean
  onFocus: (id: string) => void
  onToggleExpanded: (id: string) => void
  onClose?: (id: string) => void
  /** Row label chip (task container) — shown on the main canvas when rows > 1. */
  badge?: string
  contentHeader?: boolean
  children: ReactNode
}

function CanvasFrame({ id, title, expanded, focused, onFocus, onToggleExpanded, onClose, badge, contentHeader, children }: CanvasFrameProps) {
  const readerWidth = useReaderWidth()
  const { state } = useMenu()
  const previous = state.m2Open ? 'm2' : state.m1Open ? 'm1' : 'm0'
  const mobile = useIsMobile()
  return (
    <section
      data-reader-pane={contentHeader ? true : undefined}
      style={contentHeader && !expanded ? { '--reader-width': `${readerWidth ?? DEFAULT_SIDE_PANEL_WIDTH}px`, ...(readerWidth ? { transition: 'none' } : {}) } as CSSProperties : undefined}
      data-strip-col={id}
      className={cn('strip-canvas surface-sheet relative', expanded && 'strip-canvas--wide', focused && 'strip-canvas--focused')}
      onPointerDownCapture={() => onFocus(id)}
      aria-label={title}
    >
      {contentHeader && !mobile && !expanded && <ReaderResizeHandle edge="right" />}
      {!contentHeader && <header className="strip-canvas-bar">
        {mobile && id === MAIN_COLUMN && (
          <button type="button" className="strip-canvas-btn" aria-label="Previous panel" onClick={() => onFocus(previous)}>
            <ArrowLeft className="size-5" />
          </button>
        )}
        {badge && <span className="strip-row-label">{badge}</span>}
        <span className="strip-canvas-title" title={title}>{title}</span>
        {!mobile && <button
          type="button"
          className="strip-canvas-btn"
          title={expanded ? 'Card size' : 'Expand to full width'}
          aria-pressed={expanded}
          onClick={() => onToggleExpanded(id)}
        >
          {expanded ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
        </button>}
        {onClose && (
          <button type="button" className="strip-canvas-btn" title={badge ? 'Close row' : 'Close canvas'} onClick={() => onClose(id)}>
            <X className="size-3.5" />
          </button>
        )}
      </header>}
      <div className="strip-canvas-body">{children}</div>
    </section>
  )
}

// Detail pages manage their own scroll + padding (same rule as ContentArea);
// everything else gets the page padding so settings & co. sit aligned.
function pageClass(pathname: string): string {
  return cn('relative flex-1 min-h-0 min-w-0 overflow-auto', !isFullBleed(pathname) && !isBare(pathname) && 'p-page')
}

function RowCanvases({ row, pathname, rowLabel, onCloseRow, workspaces }: { row: CanvasRow; pathname: string; rowLabel?: string; onCloseRow?: () => void; workspaces: Workspace[] }) {
  const rowApi = useCanvasRow()!
  const { focus, setFocus, toggleExpanded, closeCanvas, navigateCanvas } = rowApi
  const onNavigate = useCallback((id: string) => (next: string) => navigateCanvas(id, next), [navigateCanvas])
  // The bare desk `/` is no canvas — the strip shows menus only until
  // something is opened (the Outlet still mounts DeskPage, invisibly).
  const hasMain = pathname !== '/'
  return (
    <>
      {hasMain ? (
        <CanvasFrame
          id={MAIN_COLUMN}
          title={titleOf(null, pathname, workspaces)}
          expanded={row.mainExpanded}
          focused={focus === MAIN_COLUMN}
          onFocus={setFocus}
          onToggleExpanded={toggleExpanded}
          badge={rowLabel}
          onClose={onCloseRow}
        >
          {/* id: maximized canvas widgets portal into #content-area, same as classic */}
          <main id="content-area" className={pageClass(pathname)}>
            <Outlet />
          </main>
        </CanvasFrame>
      ) : (
        <div hidden><Outlet /></div>
      )}
      {row.entries.map((entry) => (
        <CanvasFrame
          key={entry.id}
          id={entry.id}
          title={titleOf(entry, pathname, workspaces)}
          expanded={!!entry.expanded}
          focused={focus === entry.id}
          onFocus={setFocus}
          onToggleExpanded={toggleExpanded}
          contentHeader={entry.kind === 'document'}
          onClose={closeCanvas}
        >
          {entry.kind === 'route' ? (
            <div className={pageClass(entry.location.split('?')[0])}>
              <CanvasRouter location={entry.location} onNavigate={onNavigate(entry.id)} />
            </div>
          ) : (
            <div className="flex flex-1 min-h-0 min-w-0 items-stretch">
              <DocumentSideCard entry={entry} onClose={() => closeCanvas(entry.id)} frame={{ expanded: !!entry.expanded, onToggleExpanded: () => toggleExpanded(entry.id) }} />
            </div>
          )}
        </CanvasFrame>
      ))}
    </>
  )
}

// A row that is not active keeps its canvases (state lives in the provider)
// but renders as a ghost line of chips: walking rows should feel spatial
// without mounting every page in every row.
function GhostRow({ row, workspaces }: { row: CanvasRow; workspaces: Workspace[] }) {
  return (
    <div className="strip-ghost-row" aria-hidden>
      <span className="strip-ghost-chip strip-ghost-chip--main">{titleOf(null, row.main, workspaces)}</span>
      {row.entries.map((e) => (
        <span key={e.id} className="strip-ghost-chip">{titleOf(e, row.main, workspaces)}</span>
      ))}
    </div>
  )
}

export function StripShell() {
  const menu = useMenu()
  const { state, closeM1, closeM2 } = menu
  const [menuWidth, setMenuWidth] = useState(280)
  const rowApi = useCanvasRow()!
  const { rows, activeRow, focus, setFocus, moveRow, closeRow } = rowApi
  const mobile = useIsMobile()
  const { pathname, key } = useLocation()
  const { workspaces } = useWorkspaceListData(pathname.startsWith('/workspaces/') || rows.some(row =>
    row.main.startsWith('/workspaces/') || row.entries.some(entry => entry.kind === 'route' && entry.location.startsWith('/workspaces/'))))
  const navMod = useLayoutNavModifier()
  const scrollerRef = useRef<HTMLDivElement>(null)
  const sliding = useRef(false)

  useEscapeClose(closeM1, state.m1Open && !state.m2Open)
  useEscapeClose(closeM2, state.m2Open)

  // Publish the strip's box as CSS vars: the ISO card sizes itself from the
  // height, the expanded card from the width.
  useLayoutEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    const publish = () => {
      el.style.setProperty('--strip-w', `${el.clientWidth}px`)
      el.style.setProperty('--strip-h', `${el.clientHeight}px`)
    }
    publish()
    const ro = new ResizeObserver(publish)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Menu transitions move the focus: opening M2 focuses it ("focusing it into
  // the view"), closing a layer hands focus back to the column left of it.
  const previousKey = useRef(key)
  useEffect(() => {
    if (mobile && previousKey.current !== key && pathname !== '/') setFocus(MAIN_COLUMN)
    previousKey.current = key
  }, [mobile, key, pathname, setFocus])

  const wasM1 = useRef(state.m1Open)
  useEffect(() => {
    if (!mobile && state.m1Open && !wasM1.current && !state.m2Open) setFocus('m1')
    wasM1.current = state.m1Open
  }, [mobile, state.m1Open, state.m2Open, setFocus])

  const wasM2 = useRef(state.m2Open)
  useEffect(() => {
    if (!mobile && state.m2Open && !wasM2.current) setFocus('m2')
    if (!state.m2Open && wasM2.current && focus === 'm2') setFocus(state.m1Open ? 'm1' : MAIN_COLUMN)
    wasM2.current = state.m2Open
  }, [mobile, state.m2Open, state.m1Open, focus, setFocus])
  useEffect(() => {
    if (!state.m1Open && focus === 'm1') setFocus(mobile ? 'm0' : MAIN_COLUMN)
    if (!mobile && focus === 'm0') setFocus(state.m1Open ? 'm1' : MAIN_COLUMN)
    if (mobile && pathname === '/' && focus === MAIN_COLUMN) setFocus(state.m2Open ? 'm2' : state.m1Open ? 'm1' : 'm0')
  }, [mobile, pathname, state.m1Open, state.m2Open, focus, setFocus])

  // Focus → scroll the column into view (nearest edge, so a new canvas on
  // the right slides in without throwing the rest of the strip away).
  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    const el = scroller?.querySelector<HTMLElement>(`[data-strip-col="${CSS.escape(focus)}"]`)
    if (!scroller || !el) return
    if (!mobile) return tweenScrollLeft(scroller, targetScrollLeft(scroller, el))
    const left = el.getBoundingClientRect().left - scroller.getBoundingClientRect().left + scroller.scrollLeft
    sliding.current = true
    const cancel = tweenScrollLeft(scroller, left, () => { sliding.current = false })
    const stop = () => {
      sliding.current = false
      cancel()
    }
    scroller.addEventListener('touchstart', stop, { passive: true, once: true })
    return () => {
      scroller.removeEventListener('touchstart', stop)
      stop()
    }
  }, [mobile, focus, rows, activeRow, state.m1Open, state.m2Open, pathname])

  // Native swipes also move the insertion point for the next canvas.
  useEffect(() => {
    const strip = scrollerRef.current
    if (!mobile || !strip) return
    const settle = () => {
      if (sliding.current) return
      const left = strip.getBoundingClientRect().left
      for (const page of strip.querySelectorAll<HTMLElement>('[data-strip-col]')) {
        if (Math.abs(page.getBoundingClientRect().left - left) < 1) {
          setFocus(page.dataset.stripCol!)
          break
        }
      }
    }
    let timer: number
    const scroll = () => {
      clearTimeout(timer)
      timer = window.setTimeout(settle, 100)
    }
    strip.addEventListener('scroll', scroll)
    return () => { clearTimeout(timer); strip.removeEventListener('scroll', scroll) }
  }, [mobile, setFocus])

  const columns = useCallback((): string[] => {
    const row = rows[activeRow]
    return [
      ...(mobile ? ['m0'] : []),
      ...(state.m1Open ? ['m1'] : []),
      ...(state.m2Open ? ['m2'] : []),
      ...(pathname !== '/' ? [MAIN_COLUMN] : []),
      ...(row ? row.entries.map((e) => e.id) : []),
    ]
  }, [mobile, rows, activeRow, state.m1Open, state.m2Open, pathname])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || !e.key.startsWith('Arrow')) return
      if (!matchesNavModifier(e, navMod)) return
      const target = e.target as HTMLElement | null
      // Text fields keep their arrows (Shift+arrow selects, Ctrl+arrow jumps
      // words); dialogs keep theirs too.
      if (target?.closest(EDITABLE) || target?.closest('[role="dialog"]')) return
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const cols = columns()
        const i = Math.max(0, cols.indexOf(focus))
        const next = cols[i + (e.key === 'ArrowRight' ? 1 : -1)]
        if (!next) return
        e.preventDefault()
        setFocus(next)
      } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && rows.length > 1) {
        e.preventDefault()
        moveRow(e.key === 'ArrowDown' ? 1 : -1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [columns, focus, setFocus, moveRow, rows.length, navMod])

  // The phone strip retains the previous pages when navigating back.
  const phoneMenu: MenuContextValue = {
    ...menu,
    toggleSection(section) {
      if (section !== state.activeSection) menu.setSection(section)
      setFocus('m1')
    },
    openM2(view, entityId) {
      menu.openM2(view, entityId)
      setFocus('m2')
    },
    openM2Drawer(section, view, entityId) {
      menu.openM2Drawer(section, view, entityId)
      setFocus('m2')
    },
    openM1Drawer(section) {
      if (section !== state.activeSection) menu.setSection(section)
      setFocus('m1')
    },
    goBack() {
      const panels = columns()
      const previous = panels[panels.indexOf(focus) - 1]
      if (previous) setFocus(previous)
    },
  }

  return (
    <MenuContext.Provider value={mobile ? phoneMenu : menu}>
      <div className="strip-shell flex h-viewport w-full overflow-hidden surface-desk gap-shell p-shell">
        {!mobile && <MenuBar />}
        <div ref={scrollerRef} className="strip-scroller" style={{ '--strip-menu-space': `${(state.m1Open ? 280 : 0) + (state.m2Open ? menuWidth : 0)}px` } as CSSProperties}>
          {mobile && <div className="strip-col" data-strip-col="m0"><MenuBar page /></div>}
          {state.m1Open && (
            <div
              data-strip-col="m1"
              className={cn('strip-col strip-menu-col', focus === 'm1' && 'strip-col--focused')}
              onPointerDownCapture={() => setFocus('m1')}
            >
              <M1List section={state.activeSection} />
            </div>
          )}
          {state.m2Open && (
            <div
              data-strip-col="m2"
              style={{ width: mobile ? undefined : menuWidth, position: 'relative' }}
              className={cn('strip-col strip-menu-col', focus === 'm2' && 'strip-col--focused')}
              onPointerDownCapture={() => setFocus('m2')}
            >
              <M2Content />
              {!mobile && <MenuResizeHandle width={menuWidth} onResize={setMenuWidth} />}
            </div>
          )}
          <div className="strip-rows" style={{ transform: `translateY(${-activeRow * 100}%)` }}>
            {rows.map((row, i) => (
              <div key={row.key} className={cn('strip-row', i === activeRow && 'strip-row--active')}>
                <div className="strip-row-canvases">
                  {i === activeRow ? (
                    <RowCanvases
                      row={row}
                      workspaces={workspaces}
                      pathname={pathname}
                      rowLabel={rows.length > 1 ? row.label : undefined}
                      onCloseRow={i > 0 ? () => closeRow(row.key) : undefined}
                    />
                  ) : <GhostRow row={row} workspaces={workspaces} />}
                </div>
              </div>
            ))}
          </div>
        </div>
        <AddPanel />
        <ToolboxPanel />
      </div>
      <ToolboxFab />
      <LensFeedWidget />
    </MenuContext.Provider>
  )
}
