import { createContext, useContext, useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate, type To } from 'react-router-dom'
import { MOBILE_BREAKPOINT } from '@/hooks/use-mobile'
import { PERSONAL_SETTINGS_PATHS } from '@/lib/settings-catalog'
import { loadLayoutMode } from '@/lib/layout-mode'

// ─── Types ───────────────────────────────────────────────────────────────────

export type MenuSection = 'contexts' | 'canvases' | 'workspaces' | 'agents' | 'roles' | 'apps' | 'admin' | 'settings' | null
// 'detail' is the entity's own M2 surface (tree, sessions, URL editor);
// 'settings' is the settings section list. Creation has no M2 view — it
// happens in the content area.
export type M2View = 'detail' | 'settings' | null

export interface MenuState {
  activeSection: MenuSection
  // Mobile only: the M0 icon rail is hidden by default on small screens and
  // floats over the content while open. Ignored on desktop, where the rail
  // is always part of the layout flow.
  m0Open: boolean
  m1Open: boolean
  m2Open: boolean
  m2View: M2View
  selectedEntityId: string | null
  user: { id: string; email: string; userType: string } | null
}

export type MenuSnapshot = Omit<MenuState, 'user'>

/** Drawers are views too: keep them in browser history on phones. */
export function isMobileNavigation() {
  return window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`).matches && loadLayoutMode() !== 'strip'
}

export type MenuAction =
  | { type: 'SET_SECTION'; section: MenuSection }
  | { type: 'TOGGLE_SECTION'; section: MenuSection }
  | { type: 'TOGGLE_M0' }
  | { type: 'CLOSE_M0' }
  | { type: 'CLOSE_M1' }
  | { type: 'OPEN_M2'; view: M2View; entityId?: string | null }
  | { type: 'OPEN_M2_DRAWER'; section: MenuSection; view: M2View; entityId: string | null }
  | { type: 'OPEN_M1_DRAWER'; section: MenuSection }
  | { type: 'CLOSE_M2' }
  | { type: 'SELECT_ENTITY'; entityId: string | null }
  | { type: 'SYNC_FROM_URL'; section: MenuSection; entityId: string | null; m2View: M2View; mobile?: boolean }
  | { type: 'SET_USER'; user: MenuState['user'] }
  | { type: 'RESTORE_MENU'; menu: MenuSnapshot }

export interface MenuContextValue {
  state: MenuState
  dispatch: React.Dispatch<MenuAction>
  setSection: (section: MenuSection) => void
  toggleSection: (section: MenuSection) => void
  toggleM0: () => void
  closeM0: () => void
  closeM1: () => void
  openM2: (view: M2View, entityId?: string | null) => void
  openM2Drawer: (section: MenuSection, view: M2View, entityId: string | null) => void
  openM1Drawer: (section: MenuSection) => void
  closeM2: () => void
  selectEntity: (entityId: string | null) => void
  goBack: () => void
  navigateFromMenu: (to: To) => void
}

// ─── Context ─────────────────────────────────────────────────────────────────

export const MenuContext = createContext<MenuContextValue | null>(null)

export function useMenu(): MenuContextValue {
  const ctx = useContext(MenuContext)
  if (!ctx) throw new Error('useMenu must be used within a MenuProvider')
  return ctx
}

// ─── URL Sync ────────────────────────────────────────────────────────────────

export function sectionFromPath(pathname: string): { section: MenuSection; entityId: string | null; m2View: M2View } {
  const segments = pathname.split('/').filter(Boolean)
  const first = segments[0] || ''
  const second = segments[1] || null
  const third = segments[2] || null

  if (first === 'contexts') {
    // Settings put the section list in M2 and one section in the content area.
    return { section: 'contexts', entityId: second, m2View: third === 'settings' ? 'settings' : second ? 'detail' : null }
  }
  if (first === 'workspaces') {
    // Settings put the section list in M2 and one section in the content area.
    return { section: 'workspaces', entityId: second, m2View: third === 'settings' ? 'settings' : second ? 'detail' : null }
  }
  if (first === 'agents') {
    return { section: 'agents', entityId: second, m2View: third === 'settings' ? 'settings' : second ? 'detail' : null }
  }
  if (first === 'canvases') return { section: 'canvases', entityId: null, m2View: null }
  if (first === 'apps') return { section: 'apps', entityId: null, m2View: null }
  if (first === 'admin') return { section: 'settings', entityId: null, m2View: null }
  if (PERSONAL_SETTINGS_PATHS.includes(`/${first}`)) return { section: 'settings', entityId: null, m2View: null }
  return { section: null, entityId: null, m2View: null }
}

export function useMenuUrlSync(state: MenuState, dispatch: React.Dispatch<MenuAction>) {
  const location = useLocation()
  const navigate = useNavigate()
  const isInternalNav = useRef(false)
  const stateRef = useRef(state)
  useEffect(() => { stateRef.current = state }, [state])

  // URL → State: when the URL changes externally (browser back/forward, direct nav)
  useLayoutEffect(() => {
    if (isInternalNav.current) {
      isInternalNav.current = false
      return
    }
    let { section, entityId, m2View } = sectionFromPath(location.pathname)
    // Strip layout: menus are columns, not a drawer that yields to the page.
    // A section-less page (Appearance, Devices, About, …) keeps whatever M1/M2
    // was open — only the bare desk `/` clears them.
    if (section === null && location.pathname !== '/' && loadLayoutMode() === 'strip') {
      const s = stateRef.current
      section = s.activeSection
      entityId = s.selectedEntityId
      m2View = s.m2View
    }
    // Read the breakpoint at dispatch time rather than from a hook: this runs
    // inside an effect that must produce one dispatch per navigation, so it
    // needs the value imperatively, not as reactive state. (useIsMobile is now
    // correct on first render, but subscribing here would re-dispatch on every
    // resize across the breakpoint, which is not what SYNC_FROM_URL means.)
    // The strip layout has no drawers — its columns stay put on a phone too.
    const mobile = isMobileNavigation()
    const menu = mobile ? location.state?.canvasMenu as MenuSnapshot | undefined : undefined
    if (menu) dispatch({ type: 'RESTORE_MENU', menu })
    else dispatch({ type: 'SYNC_FROM_URL', section, entityId, m2View, mobile })
    // Keyed on location.key, not pathname: re-selecting the already-current
    // tree node navigates to the SAME pathname (mobile back button reopens the
    // drawer without changing the URL), and the drawer must still close. Every
    // navigate() call gets a fresh key, so this fires once per navigation; the
    // reducer's unchanged-guard makes same-state dispatches a no-op.
  }, [location.key, location.pathname, location.state, dispatch])

  // State → URL: navigate when entity selection changes from menu interaction
  const navigateToEntity = useCallback((path: string) => {
    isInternalNav.current = true
    navigate(path)
  }, [navigate])

  return { navigateToEntity }
}
