import { useCreateCanvas } from '@/hooks/useCreateCanvas'
import { useLayoutMode } from '@/lib/layout-mode'
import { WorkspaceAreaMenu } from '@/components/workspace/workspace-area-menu'
import { setDocumentClipboard, useDocumentClipboard } from '@/lib/document-clipboard'
import { pasteDocuments } from '@/services/document-paste'
import { canManageWorkspace } from '@/lib/workspace-access'
import { restoreBackendTrashPath, discardBackendTrashPath } from '@/services/backend-trash'
import { WorkspaceContentGate } from '@/components/workspace/workspace-content-gate'
import { useTreeNavigation } from '@/hooks/useTreeNavigation'
import { cycleTree } from '@/lib/key-bindings'
import { FolderStorageMenu } from '@/components/workspace/folder-storage-menu'
import { useStoragePolicies } from '@/hooks/useStoragePolicies'
import { resumeRuleBackfills } from '@/services/rule-backfill'
import { describePolicyTargets, policiesForPath } from '@/services/storage-policies'
import { useEffect, useLayoutEffect, useMemo, useState, useCallback, useRef } from 'react'
import { Settings, ExternalLink, GitBranch, FolderTree, Layers, LayoutDashboard, Search, Lock, Unlock, Edit2, Trash2, Database, Pin } from 'lucide-react'
import { useNavigate, useLocation } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { buildDocumentUrl, buildWorkspaceUrl, parseWorkspacePathFromUrl } from '@/utils/url-params'
import { M2Header } from '@/components/menu/shared/M2Header'
import { DEFAULT_WORKSPACE_ICON } from '@/lib/layer-style'
import { MenuTreeView } from '@/components/menu/shared/MenuTreeView'
import { isMobileNavigation, useMenu } from '@/components/shell/use-menu'
import { useCanvasRow } from '@/components/shell/strip/use-canvas-row'
import { useIsMobile } from '@/hooks/use-mobile'
import { workspaceResumeUrl } from '@/lib/last-path'
import { getWorkspace, getCachedWorkspaceTreeByName, invalidateWorkspaceTreeCache, listWorkspaceLayers, lockWorkspaceLayer, unlockWorkspaceLayer, renameWorkspaceLayer, destroyWorkspaceLayer, createPublicCanvasShare, listBackends, listWorkspacePins, pinWorkspacePath, unpinWorkspacePin, reorderWorkspacePins, workspacePinKey as pinKey, listWorkspaceTrees, type WorkspaceTreeSummary } from '@/services/workspace'
import { isDocumentPin, findTreeNodeByPath } from '@/services/workspace'
import { openCanvasToSide } from '@/lib/screen'
import type { Layer, WorkspacePin, WorkspacePathPin, Backend } from '@/services/workspace'
import { getWebuiConfig, putWebuiConfig } from '@/services/user-config'
import { WorkspacePinsTab } from './WorkspacePinsTab'
import { EditFolderDialog } from '@/components/workspaces/EditFolderDialog'
import { useTreeOperations } from '@/hooks/useTreeOperations'
import { downloadRuleLink, folderRuleLink, placementLink } from '@/lib/automation-links'
import { useToast } from '@/components/ui/use-toast'
import { useToolboxOptional } from '@/components/toolbox/use-toolbox'
import { sketchEditor } from '@/components/editors/registry'
import type { TreeNode } from '@/types/workspace'
import socketService from '@/lib/socket'
import { watchWorkspaceTreeChanges, type TreeRefreshDetail } from '@/services/workspace-tree-events'
import { matchesSearch } from '@/lib/search-text'

type TreeTab = 'pins' | 'context' | 'layers' | 'directory' | 'backends'
type TreeDataTab = 'context' | 'directory' | 'backends'

type TreeViewState = {
  selectedPath: string
  contentPath: string | null
  searchQuery: string
  expansion: Map<string, boolean>
}
const newTreeViewState = (): TreeViewState => ({
  selectedPath: '/', contentPath: null, searchQuery: '', expansion: new Map(),
})

// A tree mounts with the expansion it was left with, and a closed branch wins
// over the selection there. Opens `path` and everything above it.
function expandSavedBranch(expansion: Map<string, boolean>, root: TreeNode | null, path: string) {
  let node = root
  let at = ''
  for (const name of path.split('/').filter(Boolean)) {
    node = node?.children?.find(child => child.name === name) ?? null
    if (!node) return
    at = `${at}/${name}`
    expansion.set(node.id || at, true)
  }
}

// Default display order: Directory tree, Pins, Context tree, Context layers,
// Backends tree. The user can drag the tabs into their own order; it is kept
// in the per-user webui config (m2.tabOrder) and the FIRST tab is the one the
// panel opens on when the URL says nothing about a tree.
const DEFAULT_TAB_ORDER: TreeTab[] = ['directory', 'pins', 'context', 'layers', 'backends']
const isTreeTab = (v: unknown): v is TreeTab => typeof v === 'string' && (DEFAULT_TAB_ORDER as string[]).includes(v)
// Stored orders may predate a tab (or carry a removed one): keep the known
// ones in the stored order, append the rest in default order.
const sanitizeTabOrder = (stored: unknown): TreeTab[] => {
  const seen = Array.isArray(stored) ? stored.filter(isTreeTab).filter((t, i, a) => a.indexOf(t) === i) : []
  return [...seen, ...DEFAULT_TAB_ORDER.filter(t => !seen.includes(t))]
}

const TAB_ICONS: Record<TreeTab, React.ReactNode> = {
  pins: <Pin className="w-3.5 h-3.5" />,
  context: <GitBranch className="w-3.5 h-3.5" />,
  layers: <Layers className="w-3.5 h-3.5" />,
  directory: <FolderTree className="w-3.5 h-3.5" />,
  backends: <Database className="w-3.5 h-3.5" />,
}

const TAB_LABELS: Record<TreeTab, string> = {
  pins: 'Pins',
  context: 'Context tree',
  layers: 'Context layers',
  directory: 'Folders',
  backends: 'Storage',
}

const tabForTree = (treeName: string, layerId?: string | null): TreeTab =>
  layerId ? 'layers' : treeName === 'directory' ? 'directory' : treeName === 'backends' ? 'backends' : 'context'

export function WorkspaceM2() {
  const { state } = useMenu()
  if (!state.selectedEntityId) return null
  return <WorkspaceContentGate workspaceName={state.selectedEntityId}><WorkspaceM2Content key={state.selectedEntityId} /></WorkspaceContentGate>
}

function WorkspaceM2Content() {
  const simplified = useLayoutMode() === 'simplified'
  const { state, closeM2, openM2, openM1Drawer, navigateFromMenu } = useMenu()
  const canvasRow = useCanvasRow()
  const isMobile = useIsMobile()
  const wsName = state.selectedEntityId
  const createCanvas = useCreateCanvas()
  const navigate = useNavigate()
  const location = useLocation()
  const toolbox = useToolboxOptional()

  // Derive tab and path from URL pathname; UI-only state from query params
  const { treeName: urlTree, path: urlPath } = parseWorkspacePathFromUrl(location.pathname)
  const [catalog, setCatalog] = useState<WorkspaceTreeSummary[]>([])
  const selected = catalog.find(row => row.name === urlTree)
  const directoryName = selected?.type === 'directory' && urlTree !== 'backends' ? urlTree : 'directory'
  const contextName = simplified ? undefined : selected?.type === 'context' ? urlTree : catalog.find(row => row.name === 'context')?.name
  const treeNameForTab = useCallback((tab: TreeTab): string =>
    tab === 'context' || tab === 'layers' ? contextName ?? 'context' : tab === 'backends' ? tab : directoryName,
  [directoryName, contextName])
  const urlIsLayer = new URLSearchParams(location.search).get('layer') === '1'
  const urlLayerId = new URLSearchParams(location.search).get('layerId')
  // A bare /workspaces/<name> carries no tree — that's where the user's own
  // first tab applies; an explicit tree/path/layer in the URL always wins.
  const urlHasTreeSignal = /\/trees\/|\/path(\/|$)/.test(location.pathname) || !!urlLayerId
  const initialTab: TreeTab = urlHasTreeSignal ? tabForTree(urlTree, urlLayerId) : DEFAULT_TAB_ORDER[0]

  const [canManage, setCanManage] = useState(false)
  const [wsLabel, setWsLabel] = useState<string | null>(null)
  const [wsId, setWsId] = useState<string | null>(null)
  const [wsStyle, setWsStyle] = useState<{ icon: string | null; color: string | null }>({ icon: null, color: null })
  const [chosenTab, setActiveTab] = useState<TreeTab>(initialTab)
  const activeTab = simplified && (chosenTab === 'context' || chosenTab === 'layers') ? 'directory' : chosenTab
  useEffect(() => {
    if (!wsName) return
    let cancelled = false
    listWorkspaceTrees(wsName).then(rows => {
      if (cancelled) return
      setCatalog(rows)
      const current = rows.find(row => row.name === urlTree)
      if (current && !urlLayerId && !['directory', 'backends'].includes(urlTree)) {
        setActiveTab(current.type === 'directory' ? 'directory' : 'context')
      } else if (!rows.some(row => row.name === 'context')) {
        setActiveTab(tab => tab === 'context' || tab === 'layers' ? 'directory' : tab)
      }
    }).catch(() => {})
    return () => { cancelled = true }
  }, [wsName, urlTree, urlLayerId])
  const [contextTree, setContextTree] = useState<TreeNode | null>(null)
  const [directoryTree, setDirectoryTree] = useState<TreeNode | null>(null)
  const [backendsTree, setBackendsTree] = useState<TreeNode | null>(null)
  const [layers, setLayers] = useState<Layer[]>([])
  const [isLoadingContext, setIsLoadingContext] = useState(false)
  const [isLoadingDirectory, setIsLoadingDirectory] = useState(false)
  const [isLoadingBackends, setIsLoadingBackends] = useState(false)
  const [isLoadingLayers, setIsLoadingLayers] = useState(false)
  const [selectedPath, setSelectedPath] = useState(urlPath)
  // Backends-tree mirror roots with a resync (initial/catch-up scan) in flight
  // — badged with a spinner in the tree. Seeded from the backends list, kept
  // live via the backend.resync.changed ws event.
  const [backends, setBackends] = useState<Backend[]>()
  const [resyncingPaths, setResyncingPaths] = useState<Set<string>>(new Set())
  const [contentPath, setContentPath] = useState<string | null>(urlIsLayer && urlPath !== '/' ? urlPath : null)
  const [searchQuery, setSearchQuery] = useState('')
  const docClipboard = useDocumentClipboard(wsName)
  const treePrefix = activeTab === 'backends' ? 'backends' : activeTab === 'directory' ? 'dir' : 'ctx'
  const { policies: storagePolicies } = useStoragePolicies(wsName)
  const policyBadgeFor = useCallback((path: string): string | null => {
    if (activeTab !== 'context' && activeTab !== 'directory') return null
    if (!storagePolicies.length) return null
    const matches = policiesForPath(storagePolicies, activeTab, path)
    return matches.length ? `Stored in ${describePolicyTargets(matches)}. Settings › Automation › Rules shows the copies in progress.` : null
  }, [activeTab, storagePolicies])
  const [pins, setPins] = useState<WorkspacePin[]>([])
  const [isLoadingPins, setIsLoadingPins] = useState(false)
  // Opening a pin navigates; the URL sync below would then jump to the tree
  // tab of the target — this flag keeps the Pins tab in front for that hop.
  const [stayOnPins, setStayOnPins] = useState(false)
  const [editFolder, setEditFolder] = useState<{ path: string; treeName: string } | null>(null)
  const treeScrollRef = useRef<HTMLDivElement>(null)
  const scrollPositions = useRef(new Map<TreeTab, number>())
  const [treeViews, setTreeViews] = useState(() => Object.fromEntries(
    DEFAULT_TAB_ORDER.map(tab => [tab, newTreeViewState()]),
  ) as Record<TreeTab, TreeViewState>)
  useLayoutEffect(() => {
    if (treeScrollRef.current) treeScrollRef.current.scrollTop = scrollPositions.current.get(activeTab) ?? 0
  }, [activeTab])
  const savedView = treeViews[activeTab]
  if (savedView.selectedPath !== selectedPath || savedView.contentPath !== contentPath || savedView.searchQuery !== searchQuery) {
    setTreeViews({ ...treeViews, [activeTab]: { ...savedView, selectedPath, contentPath, searchQuery } })
  }
  const revealPinRef = useRef(false)
  // Once the user picks a tab by hand the stored default no longer applies.
  const [tabTouched, setTabTouched] = useState(false)

  // Tab order: per-user, server-persisted (webui config). Loaded once; the
  // whole config doc is kept so a save merges instead of clobbering siblings.
  const [tabOrder, setTabOrder] = useState<TreeTab[]>(DEFAULT_TAB_ORDER)
  // Mount-time snapshot: the stored default only applies to the tab the panel
  // OPENED on (URL without a tree); later URL changes are the sync below.
  const applyStoredDefault = !simplified && !urlHasTreeSignal
  useEffect(() => {
    let cancelled = false
    getWebuiConfig()
      .then(cfg => {
        if (cancelled) return
        const order = sanitizeTabOrder(cfg?.m2?.tabOrder)
        setTabOrder(order)
        if (applyStoredDefault) setActiveTab(prev => (prev === DEFAULT_TAB_ORDER[0] ? order[0] : prev))
      })
      .catch(() => {})
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const saveTabOrder = useCallback(async (next: TreeTab[]) => {
    const prev = tabOrder
    setTabOrder(next)
    try {
      // Home may have saved minimize state since this panel mounted.
      const base = await getWebuiConfig()
      await putWebuiConfig({ ...base, m2: { ...base.m2, tabOrder: next } })
    } catch { setTabOrder(prev) }
  }, [tabOrder])

  // Tab drag-to-reorder (native HTML5, same as ContentViewTabs).
  const [dragTab, setDragTab] = useState<TreeTab | null>(null)
  const [dropTab, setDropTab] = useState<{ id: TreeTab; before: boolean } | null>(null)
  const endTabDrag = () => { setDragTab(null); setDropTab(null) }
  const handleTabDrop = () => {
    if (dragTab && dropTab && dragTab !== dropTab.id) {
      const next = tabOrder.filter(t => t !== dragTab)
      const idx = next.indexOf(dropTab.id)
      if (idx >= 0) {
        next.splice(dropTab.before ? idx : idx + 1, 0, dragTab)
        if (next.some((t, i) => t !== tabOrder[i])) void saveTabOrder(next)
      }
    }
    endTabDrag()
  }

  // Keep selectedPath in sync with the URL — handles external navigation (back/forward,
  // direct links, workspace-detail navigation) where setSelectedPath is never called.
  // Reset-on-prop-change happens during render (no effect round-trip).
  const [prevUrlPath, setPrevUrlPath] = useState(urlPath)
  if (urlPath !== prevUrlPath) {
    setPrevUrlPath(urlPath)
    setSelectedPath(urlPath)
  }

  const loadRequests = useRef(new Map<string, symbol>())
  const loadTree = useCallback(async (name: string, tab: TreeDataTab, force = false, cacheInvalidated = false) => {
    const request = Symbol()
    if (tab === 'context' && !contextName) return
    const treeName = treeNameForTab(tab)
    loadRequests.current.set(tab, request)
    const current = () => loadRequests.current.get(tab) === request
    const setLoading = tab === 'context' ? setIsLoadingContext : tab === 'directory' ? setIsLoadingDirectory : setIsLoadingBackends
    const setData = tab === 'context' ? setContextTree : tab === 'directory' ? setDirectoryTree : setBackendsTree
    // Keep branches mounted while updating: replacing them with a loading
    // message also discards expansion, inline editing and scroll state.
    if (!force) setLoading(true)
    try {
      if (force && !cacheInvalidated) invalidateWorkspaceTreeCache(name, treeName)
      const res = await getCachedWorkspaceTreeByName(name, treeName)
      if (current()) setData(res)
    } catch {
      // tree unavailable
    } finally {
      if (current()) setLoading(false)
    }
  }, [treeNameForTab, contextName])

  const loadPins = useCallback(async (name: string, silent = false) => {
    const request = Symbol()
    loadRequests.current.set('pins', request)
    const current = () => loadRequests.current.get('pins') === request
    if (!silent) setIsLoadingPins(true)
    try {
      const data = await listWorkspacePins(name)
      if (current()) setPins(data)
    } catch {
      // pins unavailable (older server) — the tab just stays empty
    } finally {
      if (current()) setIsLoadingPins(false)
    }
  }, [])

  const loadLayers = useCallback(async (name: string, silent = false) => {
    const request = Symbol()
    if (!contextName) return
    loadRequests.current.set('layers', request)
    const current = () => loadRequests.current.get('layers') === request
    if (!silent) setIsLoadingLayers(true)
    try {
      const data = await listWorkspaceLayers(name, contextName)
      if (current()) setLayers(data)
    } catch {
      // Keep the last successful list on a transient refresh failure.
    } finally {
      if (current()) setIsLoadingLayers(false)
    }
  }, [contextName])

  useEffect(() => {
    if (!wsName) return
    const name = wsName
    let cancelled = false
    const requests = loadRequests.current

    async function loadAll() {
      // Fetch workspace details for label (non-blocking).
      getWorkspace(name).then(ws => { if (!cancelled) { setWsLabel(ws.label || ws.name); setCanManage(canManageWorkspace(ws)); setWsId(ws.id || null); setWsStyle({ icon: ws.icon ?? null, color: ws.color ?? null }) } }).catch(() => {})
      await Promise.all([
        loadTree(name, 'context'), loadTree(name, 'directory'), loadTree(name, 'backends'),
        loadLayers(name), loadPins(name),
      ])
    }

    loadAll()
    return () => { cancelled = true; requests.clear() }
  }, [wsName, loadTree, loadLayers, loadPins])

  const refreshAll = useCallback((name: string, treeName?: string, cacheInvalidated = false) => {
    const trees: TreeDataTab[] = ['context', 'directory', 'backends']
    for (const tab of trees) {
      if (!treeName || treeName === treeNameForTab(tab)) void loadTree(name, tab, true, cacheInvalidated)
    }
    if (!treeName || treeName === contextName) void loadLayers(name, true)
    // Pins resolve label/color/icon from the live tree — re-read with it.
    loadPins(name, true)
  }, [loadTree, loadLayers, loadPins, treeNameForTab, contextName])

  const handleRefresh = useCallback(() => {
    if (wsName) refreshAll(wsName)
  }, [wsName, refreshAll])

  // Local edits and scoped socket updates share this notification.
  useEffect(() => {
    if (!wsName) return
    const handler = (e: CustomEvent<TreeRefreshDetail>) => {
      if (e.detail?.workspaceName && e.detail.workspaceName !== wsName) return
      refreshAll(wsName, e.detail?.treeName, e.detail?.cacheInvalidated)
    }
    window.addEventListener('workspace:tree:refresh', handler as EventListener)
    return () => window.removeEventListener('workspace:tree:refresh', handler as EventListener)
  }, [wsName, refreshAll])

  // Seed the resyncing set (covers opening the menu while a scan is running).
  useEffect(() => {
    if (!wsName) return
    let cancelled = false
    const load = () => {
      setBackends(undefined)
      return listBackends(wsName)
        .then(backends => {
          if (cancelled) return
          setBackends(backends)
          setResyncingPaths(new Set(backends.filter(b => b.resyncing && b.treePath).map(b => b.treePath as string)))
        })
        .catch(() => {})
    }
    void load()
    const refresh = (event: Event) => {
      const detail = (event as CustomEvent<TreeRefreshDetail>).detail
      if (detail?.workspaceName && detail.workspaceName !== wsName) return
      if (!detail?.treeName || detail.treeName === 'backends') void load()
    }
    window.addEventListener('workspace:tree:refresh', refresh)
    return () => { cancelled = true; window.removeEventListener('workspace:tree:refresh', refresh) }
  }, [wsName])

  // Subscribe to structural updates, sharing a listener with the detail page.
  // Subscribe by BOTH name and id: synapsd tree events carry only workspaceId,
  // so a name-only subscription would never receive them.
  useEffect(() => {
    if (!wsName) return
    const channels = [`workspace:${wsName}`, wsId ? `workspace:${wsId}` : null].filter(Boolean) as string[]
    const subscribe = () => channels.forEach(ch => socketService.emit('subscribe', { channel: ch }))
    const offConnect = socketService.on('connect', subscribe)
    subscribe()

    const stopTreeEvents = watchWorkspaceTreeChanges(wsName, wsId)

    // Resync only changes the badge. Any new folders announce themselves.
    const onResync = (payload: { workspaceId?: string; treePath?: string | null; resyncing?: boolean }) => {
      if (payload?.workspaceId && wsId && payload.workspaceId !== wsId) return
      const treePath = payload?.treePath
      if (!treePath) return
      setResyncingPaths(prev => {
        const next = new Set(prev)
        if (payload.resyncing) next.add(treePath); else next.delete(treePath)
        return next
      })
    }
    socketService.on('backend.resync.changed', onResync)

    // Pins changed by any client (CLI, desktop, another tab) — only the pin
    // list moves, the trees are untouched.
    const onPins = (payload: { workspaceId?: string }) => {
      if (payload?.workspaceId && wsId && payload.workspaceId !== wsId) return
      loadPins(wsName, true)
    }
    socketService.on('pins.changed', onPins)

    return () => {
      stopTreeEvents()
      // The page may still use these channels; subscriptions are shared.
      offConnect?.()
      socketService.off('backend.resync.changed', onResync)
      socketService.off('pins.changed', onPins)
    }
  }, [wsName, wsId, loadPins])

  // Sync active tab and selected path when URL pathname changes externally.
  // Runs during render (prev-value-in-state) — initialised to null so the
  // first render applies the URL-derived state exactly like the old
  // mount-effect did.
  const [prevLocKey, setPrevLocKey] = useState<string | null>(null)
  const locKey = `${location.pathname}|${location.search}`
  if (locKey !== prevLocKey) {
    setPrevLocKey(locKey)
    const { treeName: tree, path } = parseWorkspacePathFromUrl(location.pathname)
    // A selected layer (layerId param) keeps us on the Layers tab — otherwise the
    // pathname-only derivation would kick us back to the context tree.
    const layerId = new URLSearchParams(location.search).get('layerId')
    const hasSignal = /\/trees\/|\/path(\/|$)/.test(location.pathname) || !!layerId
    if (stayOnPins) {
      setStayOnPins(false)
    } else if (hasSignal || tabTouched) {
      setActiveTab(hasSignal ? tabForTree(tree, layerId) : activeTab)
    } else {
      setActiveTab(simplified ? 'directory' : tabOrder[0])
    }
    setSelectedPath(path)
    setContentPath(path !== '/' ? path : null)
  }

  const { showProgress } = useToast()
  useEffect(() => { if (wsName) void resumeRuleBackfills(showProgress, wsName) }, [wsName, showProgress])
  const ops = useTreeOperations({
    workspaceId: wsName ?? undefined,
    treeName: treeNameForTab(activeTab),
    onRefresh: handleRefresh,
  })

  // Check IMAP mailboxes for new mail on folder navigation, at most once a
  // minute per view.
  const lastMailboxCheck = useRef(new Map<string, number>())
  useEffect(() => {
    if (!wsName) return
    const key = `${wsName}:${activeTab}:${selectedPath}`
    const operations = ops
    if (!operations.canResyncBackend(selectedPath)) return
    if (Date.now() - (lastMailboxCheck.current.get(key) || 0) < 60_000) return
    lastMailboxCheck.current.set(key, Date.now())
    void operations.onCheckMailboxes?.(selectedPath).catch(() => {})
  }, [wsName, activeTab, selectedPath, ops])

  // ── Pins ──
  const pathPins = pins.filter((p): p is WorkspacePathPin => !isDocumentPin(p))
  const pinnedKeys = new Set(pathPins.map(p => pinKey(p.tree, p.path)))
  const activeTreeName = treeNameForTab(activeTab)
  const isPathPinned = useCallback((path: string) => pinnedKeys.has(pinKey(activeTreeName, path)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pins, activeTreeName])
  const handleTogglePin = useCallback(async (path: string) => {
    if (!wsName) return
    const existing = pathPins.find(p => pinKey(p.tree, p.path) === pinKey(activeTreeName, path))
    if (existing) await unpinWorkspacePin(wsName, existing.id)
    else await pinWorkspacePath(wsName, path, activeTreeName)
    await loadPins(wsName)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wsName, pins, activeTreeName, loadPins])
  const handleUnpin = useCallback(async (pin: WorkspacePin) => {
    if (!wsName) return
    setPins(prev => prev.filter(p => p.id !== pin.id))
    try { await unpinWorkspacePin(wsName, pin.id) } finally { await loadPins(wsName) }
  }, [wsName, loadPins])
  const handleMovePin = useCallback(async (id: string, beforeId: string | null) => {
    if (!wsName) return
    const moved = pins.find(p => p.id === id)
    if (!moved) return
    const without = pins.filter(p => p.id !== id)
    const at = beforeId === null ? without.length : without.findIndex(p => p.id === beforeId)
    if (at === -1) return
    const next = [...without.slice(0, at), moved, ...without.slice(at)]
    if (next.every((p, i) => p === pins[i])) return
    setPins(next)
    try { setPins(await reorderWorkspacePins(wsName, next.map(p => p.id))) }
    catch (err) { await loadPins(wsName); throw err }
  }, [wsName, pins, loadPins])
  const handleOpenPin = useCallback((pin: WorkspacePin) => {
    if (!wsName) return
    setStayOnPins(true)
    if (isDocumentPin(pin)) { navigateFromMenu(buildDocumentUrl(wsName, pin.document)); return }
    setSelectedPath(pin.path)
    setContentPath(null)
    const url = buildWorkspaceUrl(wsName, pin.path, pin.tree)
    // Strip layout: a pin is a task container — its own row of canvases.
    if (canvasRow) { canvasRow.activateRow(`pin:${wsName}:${pin.id}`, pin.label || pin.name || pin.path, url); return }
    navigateFromMenu(url)
  }, [wsName, navigateFromMenu, canvasRow])

  const handleShowPinInTree = useCallback((pin: WorkspacePathPin) => {
    if (!wsName || pin.resolvable === false) return
    const tab = tabForTree(pin.tree)
    const tree = tab === 'context' ? contextTree : tab === 'directory' ? directoryTree : tab === 'backends' ? backendsTree : null
    expandSavedBranch(treeViews[tab].expansion, tree, pin.path)
    setStayOnPins(false)
    setTabTouched(true)
    setActiveTab(tab)
    setSelectedPath(pin.path)
    setContentPath(null)
    setSearchQuery('')
    revealPinRef.current = true
    // A phone shows the menu over the page and closes it on any navigation,
    // so the tree opens at the pin and the page stays where it is: the folder
    // to open is picked from there.
    if (isMobileNavigation()) return
    canvasRow?.setFocus('main')
    navigateFromMenu(buildWorkspaceUrl(wsName, pin.path, pin.tree))
  }, [wsName, navigateFromMenu, canvasRow, treeViews, contextTree, directoryTree, backendsTree])

  const activeTree = activeTab === 'context' ? contextTree
    : activeTab === 'directory' ? directoryTree
    : activeTab === 'backends' ? backendsTree
    : null
  const isLoadingTree = activeTab === 'context' ? isLoadingContext
    : activeTab === 'directory' ? isLoadingDirectory
    : activeTab === 'backends' ? isLoadingBackends
    : false

  useEffect(() => {
    if (!revealPinRef.current || isLoadingTree || activeTab === 'pins') return
    // Tree rows expand the selected path's ancestors during render. Wait for
    // the target to exist, including when its tree is still being fetched.
    const list = treeScrollRef.current
    const row = list?.querySelector<HTMLElement>('[data-tree-path][data-active="true"]')
    if (!list || !row) return
    // The pin goes to the top of the list so the folders under it are in view,
    // below the open parents the accordion style keeps stuck there.
    const path = row.dataset.treePath ?? ''
    const stuck = [...list.querySelectorAll<HTMLElement>('[data-tree-path]')]
      .filter(other => path.startsWith(`${other.dataset.treePath}/`) && getComputedStyle(other).position === 'sticky')
      .reduce((height, other) => height + other.offsetHeight, 0)
    list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - stuck
    revealPinRef.current = false
  }, [activeTab, selectedPath, activeTree, isLoadingTree])

  const handleTabChange = useCallback((tab: TreeTab) => {
    setTabTouched(true)
    setActiveTab(tab)
    const saved = treeViews[tab]
    setSelectedPath(saved.selectedPath)
    setContentPath(saved.contentPath)
    setSearchQuery(saved.searchQuery)
  }, [treeViews])

  const visibleTabs = useMemo<TreeTab[]>(() => simplified
    ? ['pins', 'directory', 'backends']
    : tabOrder.filter(tab => contextName || (tab !== 'context' && tab !== 'layers')),
  [simplified, tabOrder, contextName])
  const tabLabel = (tab: TreeTab) => simplified && tab === 'directory' ? 'Tree' : TAB_LABELS[tab]
  const cycleTab = useCallback((direction: number) => {
    handleTabChange(cycleTree(visibleTabs, activeTab, direction))
  }, [visibleTabs, activeTab, handleTabChange])
  const treeNavigation = useTreeNavigation(state.m2Open, cycleTab)

  const handlePathSelect = (path: string) => {
    const treeName = treeNameForTab(activeTab)
    if (simplified && !isMobile && findTreeNodeByPath(activeTree, path)?.type === 'canvas') {
      openCanvasToSide({ workspace: wsName!, tree: treeName, path })
      return
    }
    setContentPath(null)
    setSelectedPath(path)
    // Path is the URL truth — leaf type / canvas id are derived from the path
    // by the workspace page itself. No type-specific query params here.
    canvasRow?.setFocus('main')
    navigateFromMenu(buildWorkspaceUrl(wsName!, path, treeName))
  }

  const handleShowContent = useCallback((path: string, layerId?: string) => {
    setSelectedPath(path)
    setContentPath(path)
    const treeName = treeNameForTab(activeTab)
    const uiParams = new URLSearchParams()
    uiParams.set('layer', '1')
    // Resolve the single layer's own bitmap (same as picking it in the layers
    // tab) instead of the path-AND read. Context-tree only — the directory tree
    // already shows per-folder layers and doesn't offer this action.
    if (layerId) uiParams.set('layerId', layerId)
    canvasRow?.setFocus('main')
    navigateFromMenu(`${buildWorkspaceUrl(wsName!, path, treeName)}?${uiParams.toString()}`)
  }, [wsName, activeTab, navigateFromMenu, canvasRow, treeNameForTab])

  const handleOpenToSide = useCallback((path: string, treeName: string) => {
    if (!wsName) return
    if (canvasRow) { canvasRow.openCanvas({ kind: 'route', location: buildWorkspaceUrl(wsName, path, treeName) }); return }
    // A canvas opens in the shell's canvas pane, where it can be pinned to stay
    // while the trees are navigated; folders open beside the workspace page.
    if (findTreeNodeByPath(activeTree, path)?.type === 'canvas') {
      openCanvasToSide({ workspace: wsName, tree: treeName, path })
      return
    }
    window.dispatchEvent(new CustomEvent('workspace:open-to-side', {
      detail: { workspaceName: wsName, treeName, path },
    }))
  }, [wsName, canvasRow, activeTree])

  const handleShareCanvas = useCallback(async (path: string) => {
    if (!wsName) return
    const treeName = treeNameForTab(activeTab)
    const share = await createPublicCanvasShare(wsName, path, treeName)
    const url = `${window.location.origin}${share.url}`
    await navigator.clipboard?.writeText(url)
    alert(`Canvas share link copied:\n${url}`)
  }, [wsName, activeTab, treeNameForTab])

  const filteredLayers = layers.filter(l => matchesSearch(searchQuery, l.name, l.label, l.description))

  return (
    <div className="flex flex-col h-full">
      <M2Header
        title={wsLabel || wsName || 'Workspace'}
        icon={wsStyle.icon || DEFAULT_WORKSPACE_ICON}
        accentColor={wsStyle.color}
        onBack={isMobile ? () => openM1Drawer('workspaces') : closeM2}
        backLabel={isMobile ? 'Browse workspaces' : 'Back to previous view'}
        action={
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => wsName && navigateFromMenu(workspaceResumeUrl(wsName))}
              className="flex items-center justify-center w-8 h-8 rounded hover:bg-accent/50 text-muted-foreground hover:text-foreground transition-colors"
              title="Open workspace"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canManage}
              // Desktop: M2 stays open and the URL sync swaps it to the settings
              // section list, so the sections stay on screen next to the page.
              // Mobile: the drawer is an overlay that any navigation closes, so
              // going straight to a section would strand the user in General with
              // no way back to the list — show the list as its own step instead
              // (same rule as the workspace row's gear in M1).
              onClick={() => {
                if (isMobile) openM2('settings', wsName ?? null)
                else navigate(`/workspaces/${wsName}/settings/general`)
              }}
              className="flex items-center justify-center w-8 h-8 rounded hover:bg-accent/50 text-muted-foreground hover:text-foreground transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              title={canManage ? 'Settings' : 'Workspace settings require admin access'}
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
          </div>
        }
      />

      {/* Tab bar — icon only, drag to reorder (first tab = default) */}
      <div {...treeNavigation} className="flex border-b border-border bg-muted shrink-0 touch-pan-y" aria-label="Workspace trees">
        {visibleTabs.map(tab => (
          <button
            key={tab}
            type="button"
            onClick={() => {
              handleTabChange(tab)
              if (simplified && wsName && tab !== 'pins' && !isMobile) {
                navigateFromMenu(buildWorkspaceUrl(wsName, treeViews[tab].selectedPath, treeNameForTab(tab)))
              }
            }}
            title={simplified ? tabLabel(tab) : `${TAB_LABELS[tab]} — drag to reorder; the first tab opens by default`}
            aria-label={tabLabel(tab)}
            aria-pressed={activeTab === tab}
            draggable={!simplified}
            onDragStart={e => {
              e.dataTransfer.setData('text/plain', tab)
              e.dataTransfer.effectAllowed = 'move'
              setDragTab(tab)
            }}
            onDragEnd={endTabDrag}
            onDragOver={e => {
              if (!dragTab || dragTab === tab) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              const rect = e.currentTarget.getBoundingClientRect()
              const before = e.clientX < rect.left + rect.width / 2
              setDropTab(prev => (prev?.id === tab && prev.before === before ? prev : { id: tab, before }))
            }}
            onDrop={e => { e.preventDefault(); handleTabDrop() }}
            className={cn(
              'relative flex-1 flex items-center justify-center py-2 transition-colors',
              simplified && 'gap-1.5 text-xs font-medium min-h-10',
              activeTab === tab
                ? 'bg-background text-foreground border-b-2 border-foreground -mb-px'
                : 'text-muted-foreground hover:bg-background/60 hover:text-foreground',
              dragTab === tab && 'opacity-40',
              dropTab?.id === tab && dropTab.before && 'shadow-[inset_2px_0_0_0_hsl(var(--primary))]',
              dropTab?.id === tab && !dropTab.before && 'shadow-[inset_-2px_0_0_0_hsl(var(--primary))]',
            )}
          >
            {TAB_ICONS[tab]}
            {simplified && tabLabel(tab)}
            {!simplified && tab === 'pins' && pins.length > 0 && (
              <span className="absolute top-1 right-[calc(50%-14px)] min-w-[14px] h-[14px] px-0.5 rounded-full bg-primary text-primary-foreground text-[9px] leading-[14px] text-center font-medium">
                {pins.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Search box — shared across all tabs */}
      <div className="px-2 py-1.5 border-b border-border shrink-0 shadow-elevation-2 z-10">
        <div className="flex items-center gap-1.5 rounded-md border bg-muted/40 px-2 py-1">
          <Search className="w-3 h-3 shrink-0 text-muted-foreground" />
          <input
            type="search" name="workspace-tree-filter" aria-label="Search workspace tree" autoComplete="off" data-lpignore="true" data-1p-ignore="true"
            className="flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground min-w-0"
            placeholder={activeTab === 'layers' ? 'Search layers…' : activeTab === 'pins' ? 'Search pins…' : 'Search paths…'}
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      <div ref={treeScrollRef} onScroll={event => { scrollPositions.current.set(activeTab, event.currentTarget.scrollTop) }} className="flex-1 overflow-y-auto">
        <WorkspaceAreaMenu workspaceId={wsName!} treeName={treeNameForTab(activeTab)} readOnly={!canManage} className="min-h-full">
        {activeTab === 'pins' ? (
          <WorkspacePinsTab
            pins={pins}
            isLoading={isLoadingPins}
            searchQuery={searchQuery}
            isActive={pin => isDocumentPin(pin)
              ? location.pathname === buildDocumentUrl(wsName ?? '', pin.document)
              : pinKey(pin.tree, pin.path) === pinKey(urlTree, urlPath)}
            onOpen={handleOpenPin}
            onShowInTree={handleShowPinInTree}
            onUnpin={handleUnpin}
            onMove={handleMovePin}
          />
        ) : activeTab === 'layers' ? (
          <LayersList
            layers={filteredLayers}
            isLoading={isLoadingLayers}
            wsName={wsName ?? ''}
            onSelect={layer => {
              const uiParams = new URLSearchParams()
              uiParams.set('layerId', layer.id)
              uiParams.set('layer', '1')
              navigateFromMenu(`${buildWorkspaceUrl(wsName!, '/')}?${uiParams.toString()}`)
            }}
            onLock={async layer => {
              await lockWorkspaceLayer(wsName!, layer.id, wsName!, activeTreeName)
              refreshAll(wsName!)
            }}
            onUnlock={async layer => {
              await unlockWorkspaceLayer(wsName!, layer.id, wsName!, activeTreeName)
              refreshAll(wsName!)
            }}
            onRename={async (layer, newName) => {
              await renameWorkspaceLayer(wsName!, layer.id, newName, activeTreeName)
              refreshAll(wsName!)
            }}
            onDestroy={async layer => {
              if (!confirm(`Destroy layer "${layer.label || layer.name}"? This cannot be undone.`)) return
              await destroyWorkspaceLayer(wsName!, layer.id, activeTreeName)
              refreshAll(wsName!)
            }}
          />
        ) : (
          <MenuTreeView
            key={activeTab}
            expansionState={treeViews[activeTab].expansion}
            root={activeTree}
            workspaceId={wsName ?? undefined}
            treeName={activeTreeName}
            isBackendsTree={activeTab === 'backends'}
            onRestoreTrash={wsName ? path => restoreBackendTrashPath(wsName, path) : undefined}
            onDiscardTrash={wsName ? path => discardBackendTrashPath(wsName, path) : undefined}
            onAltSelect={canvasRow ? (path) => handleOpenToSide(path, treeNameForTab(activeTab)) : undefined}
            selectedPath={selectedPath}
            contentPath={contentPath}
            onSelect={handlePathSelect}
            onShowContent={activeTab === 'context' ? handleShowContent : undefined}
            onOpenToSide={handleOpenToSide}
            onShareCanvas={handleShareCanvas}
            onNewCanvas={wsName && activeTab !== 'backends' ? (parentPath) => {
              // Select the parent path and ask the content area to open the
              // create form there — canvases capture the current view, so the
              // form has to live where that view is.
              createCanvas(wsName, parentPath, activeTreeName)
            } : undefined}
            onAddDocument={wsName && toolbox ? (path, kind) => {
              const treeName = treeNameForTab(activeTab)
              // Sketching opens its own full-viewport editor bound to the path.
              if (kind === 'sketch') {
                navigate(sketchEditor.createUrl({ mode: 'workspace', workspaceName: wsName, path, treeName, treeType: activeTab === 'directory' ? 'directory' : 'context' }))
                return
              }
              // The add panel files at the selected path, so select it first.
              handlePathSelect(path)
              toolbox.openAdd(kind)
            } : undefined}
            isLoading={isLoadingTree}
            rootLabel={wsName ?? undefined}
            searchQuery={searchQuery}
            backends={backends}
            resyncingPaths={activeTab === 'backends' ? resyncingPaths : undefined}
            onFileInto={wsName ? (path) => navigate(placementLink(wsName, `${treePrefix}:${path}`, 'virtual')) : undefined}
            // A backend folder is copied by a rule, in Automation. A tree
            // folder is kept on a backend by a storage policy, set up from
            // the menu's "Mirror to" and "Copy to".
            onStoreOnBackend={wsName && activeTab === 'backends' ? (path) => navigate(placementLink(wsName, `${treePrefix}:${path}`, 'backend')) : undefined}
            renderStorageMenu={wsName && (activeTab === 'context' || activeTab === 'directory')
              ? (path, close) => <FolderStorageMenu workspaceId={wsName} tree={activeTab} path={path} onClose={close} />
              : undefined}
            onFolderRule={wsName ? (path) => navigate(folderRuleLink(wsName, `${treePrefix}:${path}`)) : undefined}
            onDownloadRule={wsName && activeTab !== 'backends' ? (path) => navigate(downloadRuleLink(wsName, `${treePrefix}:${path}`)) : undefined}
            policyBadgeFor={policyBadgeFor}
            pastedDocumentIds={docClipboard?.documentIds}
            isPathPinned={isPathPinned}
            onTogglePin={wsName ? handleTogglePin : undefined}
            onEditFolder={wsName ? (path) => setEditFolder({ path, treeName: activeTreeName }) : undefined}
            onPasteDocuments={wsName ? async (path, ids, source) => {
              // A drop names its own source and mode; the menu item and Ctrl+V
              // paste the clipboard (a cut moves).
              const move = source?.move ?? docClipboard?.operation === 'cut'
              const sourcePath = source ? source.sourcePath : docClipboard?.sourcePath
              const sourceTreeName = source ? source.sourceTreeName : docClipboard?.sourceTreeName
              const progress = showProgress({ title: move ? 'Moving…' : 'Pasting…', description: `${ids.length} document(s) → "${path}"` })
              try {
                const summary = await pasteDocuments(wsName, { treeName: activeTreeName, path }, ids, { move, sourcePath, sourceTreeName })
                progress.done({ title: 'Success', description: summary })
                if (!source) setDocumentClipboard(null)
                return true
              } catch (err) {
                progress.fail({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to paste documents', variant: 'destructive' })
                return false
              }
            } : undefined}
            {...ops}
          />
        )}
        </WorkspaceAreaMenu>
      </div>
      {editFolder && wsName && <EditFolderDialog workspaceName={wsName} treeName={editFolder.treeName} path={editFolder.path} onClose={() => setEditFolder(null)} />}
    </div>
  )
}

// ─── Layers list ──────────────────────────────────────────────────────────────

// Layer-type grouping. The list is divided into per-type sections rendered in
// this order — canvases first, then the (future) dataset type, then plain
// context layers, then the rest. Types not listed here fall through to a
// title-cased group ordered after the known ones. Forward-compatible: a new
// backend layer type shows up as its own section without a code change.
const LAYER_TYPE_META: Record<string, { label: string; order: number }> = {
  canvas: { label: 'Canvases', order: 0 },
  dataset: { label: 'Datasets', order: 1 },
  context: { label: 'Context layers', order: 2 },
  workspace: { label: 'Workspaces', order: 3 },
  universe: { label: 'Universe', order: 4 },
  label: { label: 'Labels', order: 5 },
  system: { label: 'System', order: 6 },
}
const UNKNOWN_TYPE_ORDER = 100

const titleCase = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)

const layerTypeMeta = (type: string): { label: string; order: number } =>
  LAYER_TYPE_META[type] ?? { label: `${titleCase(type)} layers`, order: UNKNOWN_TYPE_ORDER }

// Per-type row icon (matches the group it sits under).
function LayerTypeIcon({ type }: { type: string }) {
  if (type === 'canvas')
    return <LayoutDashboard className="w-3.5 h-3.5 shrink-0 text-primary" aria-label="Canvas" />
  if (type === 'dataset')
    return <Database className="w-3.5 h-3.5 shrink-0 text-secondary" aria-label="Dataset" />
  return <Layers className="w-3.5 h-3.5 shrink-0 text-muted-foreground/60" aria-label="Layer" />
}

// Group a flat layer list into ordered per-type sections.
function groupLayersByType(layers: Layer[]): Array<{ type: string; label: string; items: Layer[] }> {
  const byType = new Map<string, Layer[]>()
  for (const layer of layers) {
    const type = layer.type || 'context'
    const bucket = byType.get(type)
    if (bucket) bucket.push(layer)
    else byType.set(type, [layer])
  }
  return [...byType.entries()]
    .map(([type, items]) => ({ type, items, meta: layerTypeMeta(type) }))
    .sort((a, b) => a.meta.order - b.meta.order || a.meta.label.localeCompare(b.meta.label))
    .map(({ type, items, meta }) => ({ type, label: meta.label, items }))
}

interface LayersListProps {
  layers: Layer[]
  isLoading: boolean
  wsName: string
  onSelect: (layer: Layer) => void
  onLock: (layer: Layer) => Promise<void>
  onUnlock: (layer: Layer) => Promise<void>
  onRename: (layer: Layer, newName: string) => Promise<void>
  onDestroy: (layer: Layer) => Promise<void>
}

function LayersList({ layers, isLoading, onSelect, onLock, onUnlock, onRename, onDestroy }: LayersListProps) {
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const renameInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (renamingId) renameInputRef.current?.focus()
  }, [renamingId])

  if (isLoading) return <div className="px-3 py-3 text-xs text-muted-foreground">Loading layers…</div>
  if (!layers.length) return <div className="px-3 py-3 text-xs text-muted-foreground">No layers found</div>

  const act = async (e: React.MouseEvent, fn: () => Promise<void>) => {
    e.stopPropagation()
    try { await fn() } catch (err) { alert(err instanceof Error ? err.message : String(err)) }
  }

  const commitRename = async (layer: Layer, val: string) => {
    setRenamingId(null)
    const trimmed = val.trim()
    if (!trimmed || trimmed === layer.name) return
    try { await onRename(layer, trimmed) } catch (err) { alert(err instanceof Error ? err.message : String(err)) }
  }

  const groups = groupLayersByType(layers)

  return (
    <div className="px-2 py-1.5 space-y-2">
      {groups.map(group => (
        <div key={group.type} className="space-y-0.5">
          <div className="px-1 pt-1 pb-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            {group.label}
            <span className="ml-1 text-muted-foreground/60">({group.items.length})</span>
          </div>
          {group.items.map(layer => (
        <div
          key={layer.id}
          className="group flex items-center gap-2 rounded-l-md px-2 py-1.5 text-xs bg-card shadow-elevation-1 cursor-pointer hover:bg-accent/40 transition-colors"
          style={{ borderRight: layer.color ? `4px solid ${layer.color}` : '4px solid transparent' }}
          onClick={() => renamingId !== layer.id && onSelect(layer)}
        >
          <div
            className={cn('w-2 h-2 rounded-full shrink-0', !layer.color && 'bg-muted-foreground/20')}
            style={layer.color ? { backgroundColor: layer.color } : undefined}
          />

          <LayerTypeIcon type={layer.type} />

          {renamingId === layer.id ? (
            <input
              ref={renameInputRef}
              defaultValue={layer.label || layer.name}
              className="flex-1 bg-transparent outline-none min-w-0 font-medium border-b border-primary"
              onClick={e => e.stopPropagation()}
              onKeyDown={e => {
                if (e.key === 'Enter') commitRename(layer, (e.target as HTMLInputElement).value)
                if (e.key === 'Escape') setRenamingId(null)
              }}
              onBlur={e => commitRename(layer, e.target.value)}
            />
          ) : (
            <span className="flex-1 truncate font-medium">{layer.label || layer.name}</span>
          )}

          {/* Lock indicator — always visible when locked, hidden during rename */}
          {layer.locked && renamingId !== layer.id && (
            <Lock className="w-2.5 h-2.5 shrink-0 text-warning group-hover:hidden" />
          )}

          {/* Action buttons — visible on hover */}
          {renamingId !== layer.id && (
            <div className="flex items-center gap-0.5 reveal-on-hover">
              {layer.locked ? (
                <button
                  type="button"
                  title="Unlock layer"
                  className="p-0.5 rounded hover:bg-muted-foreground/10 text-warning hover:text-foreground touch-target"
                  onClick={e => act(e, () => onUnlock(layer))}
                >
                  <Unlock className="w-3 h-3" />
                </button>
              ) : (
                <button
                  type="button"
                  title="Lock layer"
                  className="p-0.5 rounded hover:bg-muted-foreground/10 text-muted-foreground hover:text-foreground touch-target"
                  onClick={e => act(e, () => onLock(layer))}
                >
                  <Lock className="w-3 h-3" />
                </button>
              )}
              {!layer.locked && (
                <button
                  type="button"
                  title="Rename layer"
                  className="p-0.5 rounded hover:bg-muted-foreground/10 text-muted-foreground hover:text-foreground touch-target"
                  onClick={e => { e.stopPropagation(); setRenamingId(layer.id) }}
                >
                  <Edit2 className="w-3 h-3" />
                </button>
              )}
              {!layer.locked && (
                <button
                  type="button"
                  title="Destroy layer"
                  className="p-0.5 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive touch-target"
                  onClick={e => act(e, () => onDestroy(layer))}
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </div>
          ))}
        </div>
      ))}
    </div>
  )
}
