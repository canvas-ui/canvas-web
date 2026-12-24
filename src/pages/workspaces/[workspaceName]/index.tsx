import { useLayoutMode } from '@/lib/layout-mode';
import { SimplifiedFolderBar } from '@/components/workspace/simplified-folder-bar';
import { Folder, HardDrive, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { SplitHost } from '@/components/shell/split-host';
import { splitPermissions, type SplitControls } from '@/lib/split-shortcuts';
import { usePublishAgentView } from '@/hooks/usePublishAgentView';
import { buildAgentViewContext } from '@/lib/agent-view-context';
import { useContentWindow } from '@/components/common/content-window-context';
import { WorkspaceAreaMenu } from '@/components/workspace/workspace-area-menu';
import { TrashPanel } from '@/components/workspace/trash-panel';
import { BackendTrashBrowser } from '@/components/workspaces/BackendTrashBrowser';
import { setDocumentClipboard, useDocumentClipboard } from '@/lib/document-clipboard';
import { pasteDocuments } from '@/services/document-paste';
import { backendTrashLocation } from '@/lib/backend-trash';
import { WorkspaceContentGate } from '@/components/workspace/workspace-content-gate';
import { StorageScanIndicator } from '@/components/notifications/StorageScanIndicator';
import { ManifestSnapshotIndicator } from '@/components/notifications/ManifestSnapshotIndicator';
import { useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import type { FolderEntry } from '@/components/common/document-list';
import { folderEntriesForPath } from '@/lib/tree-folders';
import { visibleAccentColor } from '@/utils/color';
import { api } from '@/lib/api';
import { API_ROUTES } from '@/config/api';
import { useToast } from '@/components/ui/use-toast';
import { useMenu } from '@/components/shell/use-menu';
import { Button } from '@/components/ui/button';
import { FormPanel } from '@/components/common/form-panel';
import { CanvasAddressBar } from '@/components/common/canvas-address-bar';
import { DefaultCanvas } from '@/components/canvas/DefaultCanvas';
import type { CanvasInfo } from '@/components/canvas/DefaultCanvas';
import { ContentViewTabs } from '@/components/common/content-view-tabs';
import { viewsFromLayerMetadata, contentViewSchema, DEFAULT_VIEW, type ContentView } from '@/components/common/content-views';
import { ContentAppView } from '@/components/common/content-app-view';
import { SchemaColumnsBoard } from '@/components/common/schema-columns-board';
import { CanvasGrid } from '@/components/canvas/CanvasGrid';
import type { WidgetFetchOpts, WidgetDocumentsResult } from '@/components/canvas/widget-types';
import type { DocumentPasteOptions } from '@/components/common/document-list';
import {
  getWorkspaceDocuments,
  getWorkspaceLayerDocuments,
  getCanvasPathDocuments,
  updateWorkspacePath,
  getCachedWorkspaceTreeByName,
  invalidateWorkspaceTreeCache,
  createWorkspaceCanvas,
  createPublicCanvasShare,
  getPublicCanvasShare,
  deletePublicCanvasShare,
  removeWorkspacePath,
  pasteDocumentsToWorkspacePath,
  importDocumentsToWorkspacePath,
  removeWorkspaceDocuments,
  deleteWorkspaceDocuments,
  destroyWorkspaceDocuments,
  purgeWorkspaceDocuments,
  buildWorkspaceDocumentSelection,
  startWorkspace,
  DEFAULT_WORKSPACE_TREE_NAME,
  treeTypeForName,
  listWorkspaceTrees,
  listBackendDocuments,
  listBackends,
  backendAddressFromTreePath,
  type Backend,
} from '@/services/workspace';
import { documentEventScope, documentRefreshScope, eventTouchesView, treeNameLookup, type EventScope, type ViewScope } from '@/lib/document-event-scope';
import { Document, TreeNode, buildDatetimeFilters, buildGeoFilters, buildLensFilters, DEFAULT_TOOLBOX_SORT } from '@/types/workspace';
import { sanitizeUrlPath, buildWorkspaceUrl, parseWorkspacePathFromUrl } from '@/utils/url-params';
import { rememberWorkspacePath } from '@/lib/last-path';
import { docInGeoSelection } from '@/utils/geo';
import { useToolbox } from '@/components/toolbox/use-toolbox';
import { useCanvasPins } from '@/components/home/use-canvas-pins';
import { useQuerySession } from '@/hooks/useQuerySession';
import type { SessionSpec } from '@/services/session';
import { useQueryDebug, type QueryDebugData } from '@/lib/query-debug';
import { QueryDebugPanel } from '@/components/common/query-debug-panel';
import { cn } from '@/lib/utils';
import socketService from '@/lib/socket';
import { refreshWorkspaceAfterImport, watchWorkspaceTreeChanges, type TreeRefreshDetail } from '@/services/workspace-tree-events';

type WorkspaceSidePane = {
  treeName: string;
  path: string;
  /** Pin the side pane to one of the path's named views (tab → side-by-side). */
  viewId?: string;
};

type FocusedPane = 'left' | 'right';
const documentCache = new Map<string, { documents: Document[]; totalCount: number }>();

function paneKey(workspaceName: string, treeName: string, path: string) {
  return `${workspaceName}\0${treeName}\0${path}`;
}

function documentKey(workspaceName: string, treeName: string, path: string, page: number, pageSize: number, search: string, filtersKey = '', layerId = '', scope = 'path') {
  return `${paneKey(workspaceName, treeName, path)}\0${page}\0${pageSize}\0${search}\0${filtersKey}\0${layerId}\0${scope}`;
}

function invalidateDocumentCache(workspaceName: string, treeName: string, path: string) {
  const prefix = paneKey(workspaceName, treeName, path);
  for (const key of documentCache.keys()) {
    if (key.startsWith(prefix)) documentCache.delete(key);
  }
}

// Drop the cached lists a socket event can have changed: entries whose
// tree/path overlaps where the event landed, whole-workspace-scope entries for
// any placement change, and entries listing a document whose content changed.
// An event we cannot place drops the whole workspace (the old behaviour) — a
// doc inserted into a non-viewed path must not stay stale on later navigation.
function invalidateCacheForEvent(workspaceName: string, scope: EventScope) {
  const prefix = `${workspaceName}\0`;
  for (const [key, entry] of documentCache) {
    if (!key.startsWith(prefix)) continue;
    const [, tree, path, , , , , , cacheScope = 'path'] = key.split('\0');
    const view: ViewScope = { tree, kind: treeTypeForName(tree), path, wholeWorkspace: cacheScope.startsWith('workspace') };
    if (eventTouchesView(scope, view, entry.documents.map(d => Number(d.id)))) documentCache.delete(key);
  }
}

// Invalidate the refresh event's target so a later navigation there doesn't
// serve stale data — even when no mounted pane currently shows that target.
// treeName without path drops the whole tree's cached paths.
function invalidateRefreshTarget(fallbackWorkspaceName: string, detail?: { workspaceName?: string; path?: string; treeName?: string }) {
  invalidateCacheForEvent(detail?.workspaceName ?? fallbackWorkspaceName, documentRefreshScope(detail));
}

export default function WorkspaceDetailPage() {
  const { workspaceName } = useParams<{ workspaceName: string }>();
  if (!workspaceName) return null;
  return <WorkspaceContentGate workspaceName={workspaceName}><WorkspaceContent /></WorkspaceContentGate>;
}

function WorkspaceContent() {
  const layout = useLayoutMode();
  const simplified = layout === 'simplified';
  const { workspaceName, treeName } = useParams<{ workspaceName: string; treeName?: string; '*'?: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { showToast, showProgress } = useToast();
  const searchParams = new URLSearchParams(location.search);
  // Stacked text queries (?q=car&q=red) refine each other (AND-narrow); a single
  // ?q / ?search is the ordinary one-shot search.
  const urlSearchQueries = (() => {
    const qs = searchParams.getAll('q').map((s) => s.trim()).filter(Boolean);
    if (qs.length > 0) return qs;
    const s = (searchParams.get('search') || '').trim();
    return s ? [s] : [];
  })();

  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [isLoadingWorkspace, setIsLoadingWorkspace] = useState(true);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [isLoadingDocuments, setIsLoadingDocuments] = useState(false);
  const [documentsTotalCount, setDocumentsTotalCount] = useState(0);
  // Search metadata for relevance-floor calibration (Settings → Database).
  const queryDebug = useQueryDebug();
  const [queryDebugData, setQueryDebugData] = useState<QueryDebugData | null>(null);
  // Turning the toggle off must drop stale numbers immediately, not leave the
  // last query's distances hanging around until the next search.
  // (State adjustment during render — see react.dev "You Might Not Need an Effect".)
  const [prevQueryDebug, setPrevQueryDebug] = useState(queryDebug);
  if (prevQueryDebug !== queryDebug) {
    setPrevQueryDebug(queryDebug);
    if (!queryDebug) setQueryDebugData(null);
  }
  // 'path' scopes to the selected tree path; 'workspace' lists every document.
  const [docScope, setDocScope] = useState<'path' | 'workspace'>('path');
  const [isStartingWorkspace, setIsStartingWorkspace] = useState(false);

  const clipboard = useDocumentClipboard(workspaceName);

  // Canvas creation is a content-area form, not a tree input or a modal: the
  // parent path comes either from the tree ("New canvas here…", which lands
  // with ?createCanvas=1) or from the current view ("Save view as canvas",
  // which pre-arms the view capture).
  const [createCanvas, setCreateCanvas] = useState<{ parentPath: string; captureView: boolean } | null>(null);
  const [saveAsCanvasName, setSaveAsCanvasName] = useState('');
  const [saveAsCanvasLoading, setSaveAsCanvasLoading] = useState(false);
  const [shareCanvasLoading, setShareCanvasLoading] = useState(false);
  const [deleteCanvasLoading, setDeleteCanvasLoading] = useState(false);
  const [publicCanvasShare, setPublicCanvasShare] = useState<{ code: string; url: string } | null>(null);

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [serverSearchQueries, setServerSearchQueries] = useState<string[]>(urlSearchQueries);
  const [ignoredSavedSearchPath, setIgnoredSavedSearchPath] = useState<string | null>(null);

  const { state: toolboxState, saveFilters, setSort, setAccentColor, setMapDocuments } = useToolbox();
  const tbAllOf = toolboxState.filters.features.allOf;
  const tbAnyOf = toolboxState.filters.features.anyOf;
  const tbNoneOf = toolboxState.filters.features.noneOf;
  const tbDatetimeFilters = buildDatetimeFilters(toolboxState.filters.timeline);
  const tbGeoFilters = buildGeoFilters(toolboxState.filters.geo);
  // Lens refine: GPS → a geo:near scope token; camera/desktop → a literal ids
  // constraint. Both live-feed ephemera, both fold into the fetch key.
  const tbLensFilters = buildLensFilters(toolboxState.filters.lens, toolboxState.filters.geo.includeUnlocated);
  const tbLensIds = toolboxState.filters.lens.ids;
  const tbScopeFilters = [...tbDatetimeFilters, ...tbGeoFilters, ...tbLensFilters];
  const tbSort = toolboxState.filters.sort ?? DEFAULT_TOOLBOX_SORT;
  const tbFiltersKey = JSON.stringify({ a: tbAllOf, b: tbAnyOf, c: tbNoneOf, d: tbScopeFilters, i: tbLensIds, s: tbSort });
  // Same key WITHOUT the live lens id-set: when only that part changed, the
  // refetch is a live-feed tick — update in place, never blink the list.
  const tbFiltersKeyNoLens = JSON.stringify({ a: tbAllOf, b: tbAnyOf, c: tbNoneOf, d: tbScopeFilters, s: tbSort });

  // Path from the URL. Derive it by parsing location.pathname with the shared
  // decoder (parseWorkspacePathFromUrl safely decodes each segment) rather than
  // the `useParams` `*` splat — React Router v7 leaves the splat percent-encoded
  // (buildWorkspaceUrl encodes segments), and reading it raw round-tripped
  // non-ASCII lossily ("Náš Domček" → "N Domek" on submit). Using the same
  // decoder as the rest of the app keeps every entry point (tree select, address
  // bar submit, reload, shared link) consistent.
  const selectedPath = String(parseWorkspacePathFromUrl(location.pathname).path);
  const selectedTreeName = treeName ?? DEFAULT_WORKSPACE_TREE_NAME;
  const [registry, setRegistry] = useState<{ workspace: string; types: Map<string, string> }>();
  const types = registry?.workspace === workspaceName ? registry?.types : undefined;
  const knownType = types?.get(selectedTreeName);
  const selectedTreeType = knownType === 'directory' || knownType === 'context' ? knownType : treeTypeForName(selectedTreeName);
  // Bulk "Purge All" is hidden in the backends tree: backend-mirrored docs
  // are purged via the tree's "Remove and purge documents" (folder-scoped) or
  // the per-doc Delete/Destroy context menu. The toolbar button queries the
  // context tree and would no-op on these directory-tree paths anyway.
  const isBackendsPath = selectedTreeName === 'backends';
  // Backends list — needed to resolve device-scoped mount nodes
  // (/device/<device>/<mount>) to their (driver, address) by treePath.
  const [wsBackends, setWsBackends] = useState<Backend[]>([]);
  useEffect(() => {
    if (!isBackendsPath || !workspaceName) return;
    listBackends(workspaceName).then(setWsBackends).catch(() => setWsBackends([]));
  }, [isBackendsPath, workspaceName]);
  // /<driver>/<address>/… backends-tree paths map to a syncable backend; used
  // for the "Unfiled only" filter (docs never filed into any other tree —
  // safe-to-purge candidates on the backend).
  const backendTarget = isBackendsPath ? backendAddressFromTreePath(selectedPath, wsBackends) : null;
  const [unfiledOnly, setUnfiledOnly] = useState(false);
  // Reset the filter when the tree/path changes (state adjustment during render).
  const unfiledResetKey = `${selectedTreeName}\0${selectedPath}`;
  const [prevUnfiledResetKey, setPrevUnfiledResetKey] = useState(unfiledResetKey);
  if (prevUnfiledResetKey !== unfiledResetKey) {
    setPrevUnfiledResetKey(unfiledResetKey);
    setUnfiledOnly(false);
  }

  const isLayerView = searchParams.get('layer') === '1';
  const selectedLayerId = searchParams.get('layerId') || null;
  // Leaf node type / canvas id are derived from the path against the loaded tree —
  // we do not encode them in the URL. The path is the source of truth, mirroring
  // the REST API. See `feedback_url_design` memory for rationale.
  const [tree, setTree] = useState<TreeNode | null>(null);
  const [sidePane, setSidePane] = useState<WorkspaceSidePane | null>(null);
  const sideTreeType = types?.get(sidePane?.treeName ?? '') === 'directory' ? 'directory' : treeTypeForName(sidePane?.treeName);
  // Read by the socket handler, which must not resubscribe when the pane moves.
  const sidePaneRef = useRef<WorkspaceSidePane | null>(null);
  useEffect(() => { sidePaneRef.current = sidePane; }, [sidePane]);
  const [focusedPane, setFocusedPane] = useState<FocusedPane>('left');
  const splitHost = useContext(SplitHost);
  const { openM1Drawer, openM2Drawer, goBack } = useMenu();
  const selectedNode = useMemo(() => {
    if (!tree || selectedPath === '/' || isLayerView) return null;
    const segments = selectedPath.split('/').filter(Boolean);
    let node: TreeNode | null = tree;
    for (const seg of segments) {
      node = node?.children?.find(c => c.name === seg) ?? null;
      if (!node) return null;
    }
    return node;
  }, [tree, selectedPath, isLayerView]);
  const selectedNodeType = selectedNode?.type === 'canvas' ? 'canvas' : null;
  // Remember where the user is so opening this workspace again resumes here
  // (see lib/last-path). Only positions that exist in the loaded tree are
  // recorded — a stale path from a deleted folder must not become sticky.
  // `tree` lags a workspace/tree switch (it is replaced, not cleared), so the
  // loader stamps which workspace+tree the current JSON belongs to.
  const loadedTreeKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!workspaceName || !tree || isLayerView) return;
    if (loadedTreeKeyRef.current !== `${workspaceName}/${selectedTreeName}`) return;
    if (selectedPath !== '/' && !selectedNode) return;
    rememberWorkspacePath(workspaceName, selectedTreeName, selectedPath);
  }, [workspaceName, tree, isLayerView, selectedPath, selectedNode, selectedTreeName]);
  // Folders only make sense in path scope, without a server query (a query
  // lists matches across the subtree, not a folder).
  const contentFolders = useMemo<FolderEntry[]>(() => {
    if (isLayerView || docScope === 'workspace' || serverSearchQueries.length > 0) return [];
    return folderEntriesForPath(tree, selectedPath);
  }, [tree, selectedPath, isLayerView, docScope, serverSearchQueries]);

  // ── Content-area views (tabs) ──────────────────────────────────────────
  // A tree path is a layer — the "task container" — and its named views live
  // in the layer's metadata (`metadata.views`). Local state is derived per
  // path-key (no effects); edits are optimistic with a PATCH behind them.
  // Root '/' is the root layer: its node is the tree itself.
  const nodeForViews = !isLayerView ? (selectedPath === '/' ? tree : selectedNode) : null;
  const contentWindow = useContentWindow();
  const viewsKey = `${selectedTreeName}\0${selectedPath}`;
  const [viewsState, setViewsState] = useState<{ key: string; views: ContentView[]; activeId: string } | null>(null);
  const pathViews = viewsState?.key === viewsKey ? viewsState.views : viewsFromLayerMetadata(nodeForViews?.metadata);
  const contentViews = contentWindow?.pinned && contentWindow.view ? [contentWindow.view, ...pathViews.filter(view => view.id !== contentWindow.view!.id)] : pathViews;
  const activeContentViewId = contentWindow?.pinned && contentWindow.view ? contentWindow.view.id : viewsState?.key === viewsKey ? viewsState.activeId : contentViews[0]?.id ?? DEFAULT_VIEW.id;
  const activeContentView = contentViews.find(v => v.id === activeContentViewId) ?? contentViews[0] ?? DEFAULT_VIEW;

  useEffect(() => { contentWindow?.selectView(activeContentView); }, [activeContentView, contentWindow]);
  const documentSchema = !isBackendsPath ? contentWindow?.schema ?? contentViewSchema(activeContentView) : undefined;
  const viewAllOf = documentSchema ? [...tbAllOf, documentSchema] : tbAllOf;
  usePublishAgentView(buildAgentViewContext({
    workspace: workspaceName ?? null, treeNameOrId: selectedTreeName,
    treeType: selectedTreeType, path: selectedPath,
    scope: docScope === 'workspace' ? 'workspace' : isLayerView ? 'layer' : 'path',
    layerId: isLayerView ? selectedLayerId : undefined, unfiledOnly,
  }, { ...toolboxState.filters, features: { ...toolboxState.filters.features, allOf: viewAllOf } }, toolboxState.geoSelection, serverSearchQueries));

  const selectContentView = (id: string) => { const view = contentViews.find(view => view.id === id); if (view) contentWindow?.selectView(view); setCurrentPage(1); setViewsState({ key: viewsKey, views: contentViews, activeId: id }); };
  const saveContentViews = (views: ContentView[], nextActiveId?: string) => {
    if (nextActiveId && nextActiveId !== activeContentViewId) { setCurrentPage(1); }
    const nextView = views.find(view => view.id === (nextActiveId ?? activeContentViewId));
    if (nextView) contentWindow?.selectView(nextView);
    setViewsState({ key: viewsKey, views, activeId: nextActiveId ?? activeContentViewId });
    // metadata is REPLACED server-side — carry the layer's other keys along.
    updateWorkspacePath(
      workspaceName!,
      selectedPath,
      { metadata: { ...(nodeForViews?.metadata ?? {}), views } },
      selectedTreeName,
    ).catch(() => {
      showToast({ title: 'View not saved', description: 'Could not persist views to the layer', variant: 'destructive' });
    });
  };
  const savedCanvasSearchQuery = selectedNodeType === 'canvas' && typeof selectedNode?.querySpec?.query === 'string'
    ? selectedNode.querySpec.query
    : '';
  const canvasInfo: CanvasInfo | null = selectedNodeType === 'canvas'
    ? { label: selectedNode?.label, description: selectedNode?.description, color: selectedNode?.color }
    : null;

  // Pinning a canvas to /home. Layer views are excluded: they are a filtered
  // read of a canvas, not an addressable canvas node of their own.
  const { isPinned, pin, unpin, pins } = useCanvasPins();
  const pinWorkspaceName = workspace?.name;
  const pinAddress = useMemo(
    () => (pinWorkspaceName && selectedNodeType === 'canvas' && !isLayerView
      ? { workspaceName: pinWorkspaceName, treeName: selectedTreeName, path: selectedPath }
      : null),
    [pinWorkspaceName, selectedNodeType, isLayerView, selectedTreeName, selectedPath],
  );
  const isCanvasPinned = pinAddress ? isPinned(pinAddress) : false;
  const pinLayerId = selectedNode?.id;
  const pinLabel = selectedNode?.label;
  const handleTogglePin = useCallback(async () => {
    if (!pinAddress) return;
    try {
      const existing = pins.find(p =>
        p.workspaceName === pinAddress.workspaceName &&
        p.treeName === pinAddress.treeName &&
        p.path === pinAddress.path);
      if (existing) {
        await unpin(existing.id);
      } else {
        await pin({ ...pinAddress, layerId: pinLayerId, label: pinLabel });
      }
    } catch (error) {
      console.error('Failed to update home pins:', error);
    }
  }, [pinAddress, pins, pin, unpin, pinLayerId, pinLabel]);
  const urlDisplay = workspaceName
    ? `${workspaceName}://${selectedPath === '/' ? '' : selectedPath.replace(/^\//, '')}`
    : '';

  // Publish the workspace accent color to the toolbox so its selected-tab
  // underline matches the content being filtered. Cleared on unmount (→ black).
  const workspaceAccent = visibleAccentColor(workspace?.color) || null;
  useEffect(() => {
    setAccentColor(workspaceAccent);
    return () => setAccentColor(null);
  }, [workspaceAccent, setAccentColor]);

  // Live canvas filter preview: while the toolbox filters are dirty on a canvas,
  // feed the widgets from a client-driven fetch (applyCanvasSpec:false) so every
  // filter edit — including loosening/removing one — reloads the canvas in real
  // time. When clean we pass undefined, so CanvasGrid uses its default
  // (server-composed) read and a saved canvas renders exactly as stored.
  const canvasFetchDocuments = useCallback(async (opts?: WidgetFetchOpts): Promise<WidgetDocumentsResult> => {
    let scopedIds = tbLensIds
    if (opts?.anyOf?.length && tbAnyOf.length) {
      const scope = await getCanvasPathDocuments(workspaceName!, selectedPath, selectedTreeName, {
        limit: 0, anyOf: tbAnyOf, ids: tbLensIds, applyCanvasSpec: false,
      })
      scopedIds = (scope.payload as Document[] || []).map(doc => doc.id)
      if (!scopedIds.length) return { payload: [], count: 0, totalCount: 0 }
    }
    const res = await getCanvasPathDocuments(workspaceName!, selectedPath, selectedTreeName, {
      limit: opts?.limit,
      offset: opts?.offset,
      page: opts?.page,
      sortBy: opts?.sortBy,
      order: opts?.order,
      // Keep the widget's fixed scope (e.g. gallery's data/mime/image) AND apply
      // the live toolbox feature filters on top.
      allOf: [...tbAllOf, ...(opts?.allOf ?? [])],
      anyOf: opts?.anyOf?.length ? opts.anyOf : tbAnyOf,
      noneOf: tbNoneOf,
      filters: tbScopeFilters,
      ids: scopedIds,
      queries: [...serverSearchQueries, ...(opts?.queries ?? []), ...(opts?.q ? [opts.q] : [])],
      applyCanvasSpec: false,
    });
    return { payload: (res.payload as Document[]) || [], count: res.count ?? undefined, totalCount: res.totalCount ?? undefined };
  // tbFiltersKey encodes all the tb* filter arrays; serverSearchQueries covers the query stack.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceName, selectedPath, selectedTreeName, tbFiltersKey, serverSearchQueries]);

  // Fetch workspace details
  useEffect(() => {
    if (!workspaceName) return;

    const fetchWorkspace = async () => {
      setIsLoadingWorkspace(true);
      try {
        const response = await api.get<{ workspace: Workspace } | Workspace>(
          `${API_ROUTES.workspaces}/${workspaceName}`
        );
        let ws: Workspace;
        if (response && 'workspace' in response) {
          ws = response.workspace as Workspace;
        } else {
          ws = response as Workspace;
        }
        setWorkspace(ws);
        // An offline workspace is NOT started here — opening the view is not
        // the same as using it. The document/tree queries this page issues will
        // wake it through the API layer, and the status pill catches up via the
        // workspace:autostarted event below.
      } catch (err) {
        const message = err instanceof Error ? err.message : `Failed to fetch workspace ${workspaceName}`;
        showToast({ title: 'Error', description: message, variant: 'destructive' });
        setWorkspace(null);
      } finally {
        setIsLoadingWorkspace(false);
      }
    };

    fetchWorkspace();
  }, [workspaceName, showToast]);

  // A query woke this workspace up (see src/lib/api.ts): reflect it in the
  // status pill, which otherwise keeps showing the stale 'inactive' it was
  // loaded with.
  useEffect(() => {
    const onAutostarted = (event: Event) => {
      const ref = (event as CustomEvent<{ workspace: string }>).detail?.workspace;
      if (!ref) return;
      setWorkspace(prev => (
        prev && (ref === prev.name || ref === prev.id) && prev.status !== 'active'
          ? { ...prev, status: 'active' }
          : prev
      ));
    };
    window.addEventListener('workspace:autostarted', onAutostarted);
    return () => window.removeEventListener('workspace:autostarted', onAutostarted);
  }, []);

  // ── Live query session ─────────────────────────────────────────────────────
  // The lens feed is a STREAM, and answering a stream with a stateless refetch
  // per frame swaps the whole list every tick. Instead the server holds the
  // candidate set: the structural scope below is one cue, the feed's id-set is
  // another (replaced per frame via setCue), and the client gets
  // {added, removed} — so only genuinely new documents are ever fetched and the
  // rendered cards keep their identity.
  //
  // Deliberately narrow: only the plain document list, only while the feed is
  // running. Layer views and backend "unfiled only" have their own read paths
  // and fall back to the refetch path below, which still keeps previous results
  // and stable keys. So does a STACKED query (?q=car&q=red): that is chained
  // AND-narrowing across separate searches, and a session ranks by one match.
  const lensLive = (tbLensIds?.length ?? 0) > 0;
  const sessionEligible = lensLive
    && (!!knownType || ['context', 'directory', 'backends'].includes(selectedTreeName))
    && !isLayerView
    && !(unfiledOnly && backendTarget)
    && serverSearchQueries.length <= 1;

  const sessionSpecs = useMemo(() => {
    const scope: SessionSpec = {
      features: { allOf: viewAllOf, anyOf: tbAnyOf, noneOf: tbNoneOf },
      filters: tbScopeFilters,
      ...(docScope === 'workspace' ? {} : { [selectedTreeType]: { tree: selectedTreeName, path: selectedPath } }),
    };
    // The first acknowledgement must not hydrate the entire structural scope
    // while the first frame is still waiting for its session ID.
    return [{ label: 'lens', spec: { ids: [] } }, { label: 'scope', spec: scope }];
  // tbFiltersKeyNoLens encodes every tb* array above; the lens id-set is a
  // separate cue on purpose (changing it must not reopen the session).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tbFiltersKeyNoLens, selectedPath, selectedTreeName, selectedTreeType, docScope, documentSchema]);

  const {
    documents: sessionDocuments,
    count: sessionCount,
    ready: sessionReady,
    setCue: setSessionCue,
    resync: resyncSession,
    rank: rankSession,
  } = useQuerySession({
    workspaceRef: workspaceName,
    specs: sessionSpecs,
    // debounce so an ingest burst converges into one delta instead of a storm.
    opts: useMemo(() => ({ mode: 'live' as const, debounceMs: 150 }), []),
    enabled: sessionEligible,
  });

  // The session is an optimization: until it is open the ordinary fetch path
  // owns the list, so a server without session support just keeps working.
  const sessionActive = sessionEligible && sessionReady;
  const sessionActiveRef = useRef(false);
  useEffect(() => { sessionActiveRef.current = sessionActive; }, [sessionActive]);

  // The search box drives the RANKING stage, not a cue. Cues (path, geo, the
  // frame's kNN survivors) build the candidate set; the text picks out what
  // matters inside it — including documents whose only match is a comment or a
  // generated summary, both of which synapsd always folds into FTS. The match
  // sticks: every later delta re-ranks against the new candidate set, so the
  // query keeps applying as the camera moves.
  const sessionQuery = serverSearchQueries.length === 1 ? serverSearchQueries[0].trim() : '';
  useEffect(() => {
    if (!sessionReady) return;
    void rankSession(
      sessionQuery ? { text: sessionQuery } : null,
      { limit: pageSize, offset: (currentPage - 1) * pageSize },
    ).catch(() => {});
  }, [sessionReady, sessionQuery, pageSize, currentPage, rankSession]);

  // Each frame REPLACES the cue — a patch would union every id the feed ever saw.
  const tbLensIdsKey = (tbLensIds ?? []).join(',');
  useEffect(() => {
    if (!sessionReady) return;
    void setSessionCue('lens', { ids: tbLensIds ?? [] }).catch(() => {});
  }, [sessionReady, tbLensIdsKey, setSessionCue, tbLensIds]);

  // The one list every consumer below reads: session-driven while the feed is
  // live, fetched otherwise.
  const listedDocuments = sessionActive ? sessionDocuments : documents;
  const listedTotalCount = sessionActive ? sessionCount : documentsTotalCount;
  // Read by the socket handler: a content-only update refreshes the view only
  // when it lists that document.
  const listedIdsRef = useRef<Set<number>>(new Set());
  useEffect(() => { listedIdsRef.current = new Set(listedDocuments.map(d => Number(d.id))); }, [listedDocuments]);

  // Publish the current result set to the toolbox map (it plots geo-tagged docs
  // as pins) and refine the content area by any drawn area — client-side, over
  // the already-fetched set, so navigating the map never triggers a re-fetch.
  const geoSelection = toolboxState.geoSelection;
  useEffect(() => { setMapDocuments(listedDocuments, workspace?.name ?? null); }, [listedDocuments, workspace?.name, setMapDocuments]);
  useEffect(() => () => setMapDocuments([]), [setMapDocuments]);
  const shownDocuments = useMemo(
    () => geoSelection ? listedDocuments.filter(d => docInGeoSelection(d, geoSelection, toolboxState.filters.geo.includeUnlocated)) : listedDocuments,
    [listedDocuments, geoSelection, toolboxState.filters.geo.includeUnlocated],
  );

  const purgeSelection = buildWorkspaceDocumentSelection(selectedPath, viewAllOf, {
    treeName: selectedTreeName, treeType: selectedTreeType,
    scope: docScope, queries: serverSearchQueries,
    anyOf: tbAnyOf, noneOf: tbNoneOf, filters: tbScopeFilters, ids: tbLensIds,
    layerId: isLayerView && selectedLayerId ? selectedLayerId : undefined,
  });
  const purgeSelectionKey = JSON.stringify([workspaceName, purgeSelection]);
  const [loadedSelectionKey, setLoadedSelectionKey] = useState('');
  const [isPurgingDocuments, setIsPurgingDocuments] = useState(false);
  const purgePendingRef = useRef(false);
  // A live ranking session and a browser-only map selection are not the same
  // server query as the list endpoint. Do not silently purge a broader set.
  const disablePurgeDocuments = isLoadingDocuments || isPurgingDocuments
    || loadedSelectionKey !== purgeSelectionKey || sessionActive || Boolean(geoSelection);

  // Fetch documents when path, tree, pagination, or workspace status changes.
  // A monotonic sequence guards against out-of-order responses: during a reembed
  // (or any socket storm) many overlapping fetches are in flight, and on a slow
  // box a stale one — an older query/scope closure — can resolve after the
  // current one and clobber the list with unrelated documents. Only the latest
  // fetch is allowed to write state.
  const fetchSeqRef = useRef(0);
  const documentFetchRef = useRef<{ key: string; refreshPending: boolean } | null>(null);
  useEffect(() => () => {
    fetchSeqRef.current++;
    documentFetchRef.current = null;
  }, []);
  // Everything that identifies the fetch EXCEPT the live lens id-set. When two
  // consecutive fetches share this identity, the trigger was a lens tick.
  const fetchIdentityRef = useRef('');
  const fetchDocuments = useCallback(async (opts?: { silent?: boolean }): Promise<void> => {
    if (!workspaceName) return;
    if (backendTrashLocation(selectedTreeName, selectedPath)) {
      fetchSeqRef.current++; documentFetchRef.current = null; fetchIdentityRef.current = '';
      setDocuments([]); setDocumentsTotalCount(0); setIsLoadingDocuments(false); return;
    }
    // While a session drives the list, a refetch would be both redundant and
    // wrong: it re-fetches every document to answer a question the deltas
    // already answered incrementally.
    if (sessionActiveRef.current) return;
    const effectiveScope = `${unfiledOnly && backendTarget ? `${docScope}:unfiled` : docScope}:${documentSchema ?? ''}`;
    const lensActive = (tbLensIds?.length ?? 0) > 0;
    const identity = documentKey(workspaceName, selectedTreeName, selectedPath, currentPage, pageSize, serverSearchQueries.join('␟'), tbFiltersKeyNoLens, (isLayerView && selectedLayerId) ? selectedLayerId : '', effectiveScope);
    const lensTickOnly = lensActive && identity === fetchIdentityRef.current;
    fetchIdentityRef.current = identity;
    const cacheKey = documentKey(workspaceName, selectedTreeName, selectedPath, currentPage, pageSize, serverSearchQueries.join('␟'), tbFiltersKey, (isLayerView && selectedLayerId) ? selectedLayerId : '', effectiveScope);
    const requestKey = `${cacheKey}\0${queryDebug}`;
    // During sync a refresh can arrive faster than the response downloads.
    // Superseding that request on every tick prevents ANY response from painting.
    // Let it finish, then reconcile once with the changes received meanwhile.
    if (opts?.silent && documentFetchRef.current?.key === requestKey) {
      documentFetchRef.current.refreshPending = true;
      return;
    }
    const seq = ++fetchSeqRef.current;
    // Live-feed ticks bypass the cache: every frame is a fresh id-set, so
    // caching would balloon the map with single-use entries.
    // Debug reads bypass the cache too: cached rows carry no distance data.
    // A refresh must hit the server even if an older in-flight response has
    // repopulated the cache since the event invalidated it.
    const cached = (opts?.silent || lensActive || queryDebug) ? undefined : documentCache.get(cacheKey);
    if (cached) {
      setDocuments(cached.documents);
      setDocumentsTotalCount(cached.totalCount);
      setLoadedSelectionKey(purgeSelectionKey);
      setIsLoadingDocuments(false);
    }
    // Background refreshes (socket events, post-mutation reconcile) and live
    // lens ticks update the list in place. Skipping the loading spinner keeps
    // the previous results rendered — no blink.
    // Paint cached metadata immediately, then revalidate against the local
    // index. Connector polling and socket updates remain independent of this read.
    const silent = opts?.silent ?? (lensTickOnly || !!cached);
    if (!silent) setIsLoadingDocuments(true);
    const activeFetch = { key: requestKey, refreshPending: false };
    documentFetchRef.current = activeFetch;
    try {
      let response;
      if (unfiledOnly && backendTarget) {
        // Backend mirror with the "unfiled only" filter: documents present on
        // the backend but never filed into any other tree (safe to purge).
        response = await listBackendDocuments(workspaceName, backendTarget.driver, backendTarget.address, {
          linked: false,
          limit: pageSize,
          offset: (currentPage - 1) * pageSize,
        });
      } else if (isLayerView && selectedLayerId && docScope !== 'workspace') {
        response = await getWorkspaceLayerDocuments(workspaceName, selectedTreeName, selectedLayerId, {
          limit: pageSize,
          page: currentPage,
          queries: serverSearchQueries,
          allOf: viewAllOf,
          anyOf: tbAnyOf,
          noneOf: tbNoneOf,
          filters: tbScopeFilters,
          ids: tbLensIds,
          sortBy: tbSort.sortBy || undefined,
          order: tbSort.order,
        });
      } else {
        response = await getWorkspaceDocuments(workspaceName, selectedPath, viewAllOf, {
          limit: pageSize,
          page: currentPage,
          treeName: selectedTreeName,
          treeType: selectedTreeType,
          queries: serverSearchQueries,
          anyOf: tbAnyOf,
          noneOf: tbNoneOf,
          filters: tbScopeFilters,
          ids: tbLensIds,
          sortBy: tbSort.sortBy || undefined,
          order: tbSort.order,
          // Whole-workspace scope lists every doc in the DB, including backend
          // mirrors (they live in their own tree now — no opt-in flag needed).
          scope: docScope,
          // Only meaningful with a text query — the server attaches image kNN
          // distances for the query (the LAST one of a refine stack). Ask for a
          // deep window: the nearest 25 of ANY query cluster tightly, so a short
          // list shows no boundary and invites a floor picked from noise.
          debug: queryDebug && serverSearchQueries.length > 0,
          debugLimit: 200,
        });
      }
      const nextDocuments = (response.payload as Document[]) || [];
      const nextTotalCount = response.totalCount || response.count || 0;
      // Cache is keyed by the exact query/scope, so store regardless of order —
      // but only the latest fetch may paint the live list.
      if (!lensActive && !activeFetch.refreshPending) documentCache.set(cacheKey, { documents: nextDocuments, totalCount: nextTotalCount });
      if (seq !== fetchSeqRef.current) return;
      // Calibration data rides beside the payload; it is absent unless the
      // toggle is on AND the search had a text query.
      const dbg = (response as { debug?: { distances?: Array<{ id: number; distance: number }>; imageDistances?: Array<{ id: number; distance: number }> } }).debug;
      const distances = dbg?.imageDistances ?? dbg?.distances ?? null;
      setQueryDebugData(distances
        ? { query: serverSearchQueries[serverSearchQueries.length - 1] ?? '', distances }
        : null);
      if (lensTickOnly) {
        // Stable scene: identical id sequence → return prev, React bails out
        // and nothing re-renders. (Only safe on lens ticks — a background
        // refresh with the same ids may carry updated CONTENT.)
        setDocuments(prev =>
          prev.length === nextDocuments.length && prev.every((d, i) => d.id === nextDocuments[i].id)
            ? prev
            : nextDocuments,
        );
      } else {
        setDocuments(nextDocuments);
      }
      setDocumentsTotalCount(nextTotalCount);
      setLoadedSelectionKey(purgeSelectionKey);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Failed to fetch documents';
      showToast({ title: 'Error', description: message, variant: 'destructive' });
      setDocuments([]);
      setDocumentsTotalCount(0);
    } finally {
      if (documentFetchRef.current === activeFetch) documentFetchRef.current = null;
      if (seq === fetchSeqRef.current) setIsLoadingDocuments(false);
      if (seq === fetchSeqRef.current && activeFetch.refreshPending) {
        void fetchDocuments({ silent: true });
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceName, selectedPath, selectedTreeName, selectedTreeType, selectedLayerId, isLayerView, currentPage, pageSize, workspace?.status, serverSearchQueries, tbFiltersKey, docScope, unfiledOnly, queryDebug, documentSchema]);

  useEffect(() => {
    const run = () => fetchDocuments();
    void run();
  }, [fetchDocuments]);

  useEffect(() => {
    const onOpenToSide = (event: Event) => {
      const detail = (event as CustomEvent<WorkspaceSidePane & { workspaceName?: string }>).detail;
      if (!detail || detail.workspaceName !== workspaceName) return;
      setSidePane({ treeName: detail.treeName || DEFAULT_WORKSPACE_TREE_NAME, path: sanitizeUrlPath(detail.path || '/') });
      setFocusedPane('left');
    };
    window.addEventListener('workspace:open-to-side', onOpenToSide);
    return () => window.removeEventListener('workspace:open-to-side', onOpenToSide);
  }, [workspaceName, selectedTreeName, selectedPath]);

  useEffect(() => {
    const onDocumentsRefresh = (event: Event) => {
      const detail = (event as CustomEvent).detail as { workspaceName?: string; path?: string; treeName?: string } | undefined;
      if (detail?.workspaceName && detail.workspaceName !== workspaceName) return;
      if (workspaceName) invalidateRefreshTarget(workspaceName, detail);
      if (!eventTouchesView(documentRefreshScope(detail), {
        tree: selectedTreeName, kind: selectedTreeType, path: selectedPath, wholeWorkspace: docScope === 'workspace',
      })) return;
      if (workspaceName) invalidateDocumentCache(workspaceName, selectedTreeName, selectedPath);
      if (sessionActiveRef.current) { void resyncSession(); return; }
      fetchDocuments({ silent: true });
    };

    window.addEventListener('workspace:documents:refresh', onDocumentsRefresh);
    return () => window.removeEventListener('workspace:documents:refresh', onDocumentsRefresh);
  }, [fetchDocuments, workspaceName, selectedPath, selectedTreeName, selectedTreeType, docScope, resyncSession]);

  // Live-refresh the content area when documents change in the DB (CLI, agents,
  // hooks, other clients). The backend forwards synapsd document events over the
  // workspace socket channel keyed by workspace id. We subscribe but never
  // unsubscribe on cleanup so we don't tear down a sibling component's
  // subscription to the same channel.
  const wsChannelName = workspace?.name;
  const wsChannelId = workspace?.id;
  useEffect(() => {
    if (!workspaceName || (!wsChannelName && !wsChannelId)) return;
    const channels = [wsChannelName, wsChannelId].filter(Boolean).map(id => `workspace:${id}`);
    const subscribe = () => channels.forEach(ch => socketService.emit('subscribe', { channel: ch }));
    subscribe();
    const offConnect = socketService.on('connect', subscribe);

    // Tree ids → names: document events address trees by id.
    let treeNames = new Map<string, string>();
    let cancelled = false;
    const loadTreeNames = () => {
      listWorkspaceTrees(workspaceName)
        .then(trees => {
          if (cancelled) return;
          treeNames = treeNameLookup(trees);
          setRegistry({ workspace: workspaceName, types: new Map(trees.map(tree => [tree.name, tree.type])) });
        })
        .catch(() => { /* unresolved ids just match every tree of their kind */ });
    };
    loadTreeNames();

    // Throttled, not only debounced: a steady ingest (IMAP sync) never leaves
    // a quiet 200 ms gap, and firing on every gap it does leave refetched the
    // view several times a second. First refresh after 200 ms, then at most
    // one per REFRESH_MIN_INTERVAL_MS while events keep coming.
    const REFRESH_MIN_INTERVAL_MS = 1500;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastRun = 0;
    let mainDirty = false;
    let sideDirty: WorkspaceSidePane | null = null;
    const runRefresh = () => {
      timer = null;
      lastRun = Date.now();
      // The side-by-side pane fetches on its own; it listens for this event.
      if (sideDirty) {
        const { treeName, path } = sideDirty;
        sideDirty = null;
        window.dispatchEvent(new CustomEvent('workspace:documents:refresh', { detail: { workspaceName, treeName, path } }));
      }
      if (!mainDirty) return;
      mainDirty = false;
      // A session usually learns about a write on its own (precise key-touch
      // invalidation → a delta). It cannot when a cue has no keys to
      // invalidate — a scope cue over a tree path that did not exist yet
      // consulted no bitmap, so documents arriving there push nothing. This
      // resync closes that gap and costs one bitmap read, no document loads.
      if (sessionActiveRef.current) { void resyncSession(); return; }
      fetchDocuments({ silent: true });
    };
    const makeHandler = (eventName: string) => (payload: unknown) => {
      if (eventName.startsWith('tree.created') || eventName.startsWith('tree.renamed')) loadTreeNames();
      const scope = documentEventScope(eventName, payload, treeNames);
      // Cache first, for every event: other paths must not serve stale lists
      // later, even when the open view is untouched.
      invalidateCacheForEvent(workspaceName, scope);
      const view: ViewScope = {
        tree: selectedTreeName, kind: selectedTreeType, path: selectedPath,
        wholeWorkspace: docScope === 'workspace',
      };
      const side = sidePaneRef.current;
      if (side && eventTouchesView(scope, { tree: side.treeName, kind: sideTreeType, path: side.path })) sideDirty = side;
      if (eventTouchesView(scope, view, listedIdsRef.current)) mainDirty = true;
      if (!mainDirty && !sideDirty) return;
      if (timer) return;
      timer = setTimeout(runRefresh, Math.max(200, lastRun + REFRESH_MIN_INTERVAL_MS - Date.now()));
    };

    const events = [
      'document.inserted', 'document.inserted.batch', 'document.updated', 'document.moved', 'document.moved.batch', 'document.removed', 'document.deleted',
      'document.removed.batch', 'document.deleted.batch',
      // Membership. document.updated/removed also fire on a link/unlink, but
      // only as deprecated aliases scheduled for removal — these are the ones
      // that survive.
      'document.linked', 'document.unlinked',
      'document.linked.batch', 'document.unlinked.batch',
      'tree.document.inserted', 'tree.document.inserted.batch',
      'tree.document.removed', 'tree.document.removed.batch',
      'tree.document.deleted', 'tree.document.deleted.batch',
      // Layer merge/subtract moves docs between layers (membership-only, no
      // per-doc events) — refresh the content area on these too.
      'tree.layer.merged', 'tree.layer.subtracted',
      // Only to refresh the id → name lookup.
      'tree.created', 'tree.renamed',
    ];
    const handlers = events.map(ev => [ev, makeHandler(ev)] as const);
    handlers.forEach(([ev, fn]) => socketService.on(ev, fn));

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      offConnect?.();
      handlers.forEach(([ev, fn]) => socketService.off(ev, fn));
    };
  }, [workspaceName, wsChannelId, wsChannelName, selectedTreeName, selectedTreeType, sideTreeType, selectedPath, docScope, fetchDocuments, resyncSession]);

  // Reset pagination / saved-search suppression when the addressed view changes
  // (state adjustment during render, not an effect).
  const pageResetKey = `${selectedPath}\0${selectedTreeName}\0${selectedLayerId ?? ''}\0${docScope}`;
  const [prevPageResetKey, setPrevPageResetKey] = useState(pageResetKey);
  if (prevPageResetKey !== pageResetKey) {
    setPrevPageResetKey(pageResetKey);
    setCurrentPage(1);
    setIgnoredSavedSearchPath(null);
  }

  // Leaving whole-workspace scope is implicit when the user navigates to a path.
  const scopeResetKey = `${selectedPath}\0${selectedTreeName}\0${selectedLayerId ?? ''}`;
  const [prevScopeResetKey, setPrevScopeResetKey] = useState(scopeResetKey);
  if (prevScopeResetKey !== scopeResetKey) {
    setPrevScopeResetKey(scopeResetKey);
    setDocScope('path');
  }

  const openCreateCanvas = (parentPath: string, captureView: boolean) => {
    const defaultName = parentPath === '/' ? 'canvas' : (parentPath.split('/').pop() || 'canvas');
    setSaveAsCanvasName(defaultName);
    setCreateCanvas({ parentPath, captureView });
  };

  // The M2 tree's "New canvas here…" navigates to the parent path with this
  // flag; consume it so a reload or back-navigation does not reopen the form.
  const wantsCreateCanvas = searchParams.get('createCanvas') === '1';
  // Open the form when the flag appears (state adjustment during render;
  // initialized to false so a direct landing on ?createCanvas=1 still opens it).
  const [prevWantsCreateCanvas, setPrevWantsCreateCanvas] = useState(false);
  if (prevWantsCreateCanvas !== wantsCreateCanvas) {
    setPrevWantsCreateCanvas(wantsCreateCanvas);
    if (wantsCreateCanvas) openCreateCanvas(selectedPath, false);
  }
  // Consuming the flag from the URL is a real side effect — keep it in an effect.
  useEffect(() => {
    if (!wantsCreateCanvas) return;
    const params = new URLSearchParams(location.search);
    params.delete('createCanvas');
    const nextSearch = params.toString();
    navigate(`${location.pathname}${nextSearch ? `?${nextSearch}` : ''}${location.hash}`, { replace: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsCreateCanvas, selectedPath]);

  // Reflect a query stack into the URL (?q=a&q=b) so it is shareable/back-navigable.
  const syncQueriesToUrl = useCallback((queries: string[]) => {
    const params = new URLSearchParams(location.search);
    params.delete('q');
    params.delete('search');
    for (const q of queries) { params.append('q', q); }
    const nextSearch = params.toString();
    navigate(`${location.pathname}${nextSearch ? `?${nextSearch}` : ''}${location.hash}`);
  }, [location.pathname, location.search, location.hash, navigate]);

  // URL is the source of truth for the query stack: when it changes, mirror it
  // into state (state adjustment during render, not an effect).
  const urlQueriesKey = JSON.stringify([searchParams.has('q'), ...urlSearchQueries]);
  const [prevUrlQueriesKey, setPrevUrlQueriesKey] = useState(urlQueriesKey);
  if (prevUrlQueriesKey !== urlQueriesKey) {
    setPrevUrlQueriesKey(urlQueriesKey);
    setServerSearchQueries(urlSearchQueries);
    setCurrentPage(1);
  }

  // Apply a canvas node's saved query when landing on it without an explicit
  // URL query (same render-time adjustment pattern as above).
  const savedQueryKey = `${urlQueriesKey}\0${selectedNodeType ?? ''}\0${savedCanvasSearchQuery}\0${selectedPath}\0${ignoredSavedSearchPath ?? ''}`;
  const [prevSavedQueryKey, setPrevSavedQueryKey] = useState(savedQueryKey);
  if (prevSavedQueryKey !== savedQueryKey) {
    setPrevSavedQueryKey(savedQueryKey);
    if (!(searchParams.has('q') || urlSearchQueries.length > 0 || selectedNodeType !== 'canvas' || ignoredSavedSearchPath === selectedPath)) {
      setServerSearchQueries(savedCanvasSearchQuery ? [savedCanvasSearchQuery] : []);
      setCurrentPage(1);
    }
  }

  // Append a query to the stack (refine). Empty input is ignored; duplicates skipped.
  const handleBackendSearch = useCallback((query: string) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    setIgnoredSavedSearchPath(null);
    setServerSearchQueries((prev) => {
      if (prev.includes(trimmed)) return prev;
      const next = [...prev, trimmed];
      syncQueriesToUrl(next);
      setCurrentPage(1);
      return next;
    });
  }, [syncQueriesToUrl, setIgnoredSavedSearchPath, setServerSearchQueries, setCurrentPage]);

  // Remove one query chip (or clear all when index < 0).
  const handleRemoveBackendQuery = useCallback((index: number) => {
    setServerSearchQueries((prev) => {
      const next = index < 0 ? [] : prev.filter((_, i) => i !== index);
      if (next.length === 0) { setIgnoredSavedSearchPath(selectedPath); }
      syncQueriesToUrl(next);
      setCurrentPage(1);
      return next;
    });
  }, [syncQueriesToUrl, selectedPath, setIgnoredSavedSearchPath, setServerSearchQueries, setCurrentPage]);

  const currentSearchQuery = serverSearchQueries.join(' ').trim();
  const canSaveChanges = Boolean(toolboxState.activeContextType)
    && (toolboxState.isDirty || currentSearchQuery !== (selectedNodeType === 'canvas' ? savedCanvasSearchQuery : (toolboxState.savedSearchQuery || '')));

  // Full tree JSON is expensive for directory trees. Load it once per tree and
  // refresh only when the backend tells us tree metadata changed.
  // No workspace addressed → no tree (guarded state adjustment during render).
  if (!workspaceName && tree !== null) setTree(null);
  useEffect(() => {
    let cancelled = false;
    if (!workspaceName) return;

    let requestSeq = 0;
    let hasTree = false;
    const loadTree = (force = false) => {
      const seq = ++requestSeq;
      if (force) invalidateWorkspaceTreeCache(workspaceName, selectedTreeName);
      getCachedWorkspaceTreeByName(workspaceName, selectedTreeName)
        .then(res => { if (!cancelled && seq === requestSeq) { hasTree = true; loadedTreeKeyRef.current = `${workspaceName}/${selectedTreeName}`; setTree(res); } })
        .catch(() => { if (!cancelled && seq === requestSeq && !hasTree) setTree(null); });
    };

    loadTree(false);

    const onTreeRefresh = (e: Event) => {
      const detail = (e as CustomEvent<TreeRefreshDetail>).detail;
      if (detail?.workspaceName && detail.workspaceName !== workspaceName) return;
      if (detail?.treeName && detail.treeName !== selectedTreeName) return;
      loadTree(!detail?.cacheInvalidated);
    };
    window.addEventListener('workspace:tree:refresh', onTreeRefresh);

    const stopTreeEvents = watchWorkspaceTreeChanges(workspaceName, wsChannelId);

    return () => {
      cancelled = true;
      stopTreeEvents();
      window.removeEventListener('workspace:tree:refresh', onTreeRefresh);
    };
  }, [workspaceName, selectedTreeName, wsChannelId]);

  // Not on a shareable canvas → no public-share state (guarded state adjustment
  // during render; the effect below only handles the fetch).
  const isShareableCanvas = Boolean(workspaceName) && selectedNodeType === 'canvas' && !isLayerView;
  if (!isShareableCanvas && publicCanvasShare !== null) setPublicCanvasShare(null);
  useEffect(() => {
    let cancelled = false;
    if (!workspaceName || selectedNodeType !== 'canvas' || isLayerView) return;

    getPublicCanvasShare(workspaceName, selectedPath, selectedTreeName)
      .then(share => { if (!cancelled) setPublicCanvasShare(share); })
      .catch(() => { if (!cancelled) setPublicCanvasShare(null); });

    return () => { cancelled = true; };
  }, [workspaceName, selectedPath, selectedTreeName, selectedNodeType, isLayerView]);

  const handleStartWorkspace = async () => {
    if (!workspace) return;
    setIsStartingWorkspace(true);
    try {
      const updated = await startWorkspace(workspaceName || workspace.id);
      setWorkspace(updated);
      showToast({ title: 'Success', description: 'Workspace started successfully' });
      window.dispatchEvent(new CustomEvent('workspaces:refresh'));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to start workspace';
      showToast({ title: 'Error', description: message, variant: 'destructive' });
    } finally {
      setIsStartingWorkspace(false);
    }
  };

  const handleRemoveDocument = async (documentId: number) => {
    if (!workspace) return;
    const progress = showProgress({ title: 'Removing…', description: `Document from "${selectedPath}"` });
    try {
      await removeWorkspaceDocuments(workspaceName || workspace.id, [documentId], selectedPath, [], selectedTreeName, selectedTreeType, { trashIfOrphaned: true });
      invalidateDocumentCache(workspaceName || workspace.id, selectedTreeName, selectedPath);
      setDocuments(prev => prev.filter(doc => doc.id !== documentId));
      setDocumentsTotalCount(prev => Math.max(0, prev - 1));
      progress.done({ title: 'Success', description: 'Document removed from workspace path.' });
    } catch (err) {
      progress.fail({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to remove document', variant: 'destructive' });
    }
  };

  const handleDeleteDocument = async (documentId: number) => {
    if (!workspace) return;
    const progress = showProgress({ title: 'Deleting…', description: `Document from "${selectedPath}"` });
    try {
      await deleteWorkspaceDocuments(workspaceName || workspace.id, [documentId], selectedPath, [], selectedTreeName, selectedTreeType);
      invalidateDocumentCache(workspaceName || workspace.id, selectedTreeName, selectedPath);
      setDocuments(prev => prev.filter(doc => doc.id !== documentId));
      setDocumentsTotalCount(prev => Math.max(0, prev - 1));
      progress.done({ title: 'Success', description: 'Document deleted.' });
    } catch (err) {
      progress.fail({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to delete document', variant: 'destructive' });
    }
  };

  const handleRemoveDocuments = async (documentIds: number[]) => {
    if (!workspace) return;
    const progress = showProgress({ title: 'Removing…', description: `${documentIds.length} document(s) from "${selectedPath}"` });
    try {
      await removeWorkspaceDocuments(workspaceName || workspace.id, documentIds, selectedPath, [], selectedTreeName, selectedTreeType, { trashIfOrphaned: true });
      invalidateDocumentCache(workspaceName || workspace.id, selectedTreeName, selectedPath);
      setDocuments(prev => prev.filter(doc => !documentIds.includes(doc.id)));
      setDocumentsTotalCount(prev => Math.max(0, prev - documentIds.length));
      progress.done({ title: 'Success', description: `${documentIds.length} document(s) removed.` });
    } catch (err) {
      progress.fail({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to remove documents', variant: 'destructive' });
    }
  };

  const handleDeleteDocuments = async (documentIds: number[]) => {
    if (!workspace) return;
    const progress = showProgress({ title: 'Deleting…', description: `${documentIds.length} document(s)` });
    try {
      await deleteWorkspaceDocuments(workspaceName || workspace.id, documentIds, selectedPath, [], selectedTreeName, selectedTreeType);
      invalidateDocumentCache(workspaceName || workspace.id, selectedTreeName, selectedPath);
      setDocuments(prev => prev.filter(doc => !documentIds.includes(doc.id)));
      setDocumentsTotalCount(prev => Math.max(0, prev - documentIds.length));
      progress.done({ title: 'Success', description: `${documentIds.length} document(s) deleted.` });
    } catch (err) {
      progress.fail({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to delete documents', variant: 'destructive' });
    }
  };

  const handleDestroyDocument = async (documentId: number) => {
    if (!workspace) return;
    const progress = showProgress({ title: 'Destroying…', description: `Document and its backend copies` });
    try {
      const result = await destroyWorkspaceDocuments(workspaceName || workspace.id, [documentId]);
      if (result.failed?.length) {
        progress.fail({ title: 'Error', description: result.failed[0].reason, variant: 'destructive' });
        return;
      }
      setDocuments(prev => prev.filter(doc => doc.id !== documentId));
      setDocumentsTotalCount(prev => Math.max(0, prev - 1));
      progress.done({ title: 'Destroyed', description: 'Document removed from all backends.' });
    } catch (err) {
      progress.fail({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to destroy document', variant: 'destructive' });
    }
  };

  const handleDestroyDocuments = async (documentIds: number[]) => {
    if (!workspace) return;
    const progress = showProgress({ title: 'Destroying…', description: `${documentIds.length} document(s) and their backend copies` });
    try {
      const result = await destroyWorkspaceDocuments(workspaceName || workspace.id, documentIds);
      const succeededIds = new Set(result.successful?.filter(r => r.docDeleted).map(r => r.id) ?? []);
      setDocuments(prev => prev.filter(doc => !succeededIds.has(doc.id)));
      setDocumentsTotalCount(prev => Math.max(0, prev - succeededIds.size));
      const msg = [
        result.successful?.length ? `${result.successful.length} destroyed` : null,
        result.failed?.length ? `${result.failed.length} failed` : null,
      ].filter(Boolean).join(', ');
      if (result.failed?.length) progress.fail({ title: 'Destroy incomplete', description: msg, variant: 'destructive' });
      else progress.done({ title: 'Destroyed', description: msg || 'No documents destroyed' });
    } catch (err) {
      progress.fail({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to destroy documents', variant: 'destructive' });
    }
  };

  const handleCopyDocuments = (documentIds: number[]) => {
    if (!workspaceName) return;
    setDocumentClipboard({ workspaceName, documentIds, operation: 'copy', sourcePath: selectedPath, sourceTreeName: selectedTreeName });
    showToast({ title: 'Copied', description: `${documentIds.length} document(s) copied to clipboard` });
  };

  const handleCutDocuments = (documentIds: number[]) => {
    if (!workspaceName) return;
    setDocumentClipboard({ workspaceName, documentIds, operation: 'cut', sourcePath: selectedPath, sourceTreeName: selectedTreeName });
    showToast({ title: 'Cut', description: `${documentIds.length} document(s) cut to clipboard` });
  };


  const handlePasteDocuments = async (path: string, documentIds: number[], options: DocumentPasteOptions = {}): Promise<boolean> => {
    if (!workspaceName) return false;
    // "Link to…" targets an explicit tree (options.target*); a plain paste
    // targets whatever tree is in view. The former lets you link documents out
    // of a read-only backends path into a context/directory tree.
    const targetTreeName = options.targetTreeName ?? selectedTreeName;
    const targetTreeType = options.targetTreeType ?? selectedTreeType;
    const move = options.move ?? clipboard?.operation === 'cut';
    const sourceTreeName = options.sourceTreeName || clipboard?.sourceTreeName;
    const sourcePath = options.sourcePath || clipboard?.sourcePath;
    const progress = showProgress({ title: move ? 'Moving…' : 'Pasting…', description: `${documentIds.length} document(s) → "${path}"` });
    try {
      const summary = await pasteDocuments(workspaceName, { treeName: targetTreeName, treeType: targetTreeType, path }, documentIds, { move, sourcePath, sourceTreeName });
      invalidateDocumentCache(workspaceName, targetTreeName, path);
      if (move && sourcePath && sourceTreeName) invalidateDocumentCache(workspaceName, sourceTreeName, sourcePath);
      // Done as far as the user is concerned: the server has the documents.
      // The list reload below is ours.
      progress.done({ title: 'Success', description: summary });
      // A drag-and-drop or "Link to…" names its own source; only a clipboard
      // paste consumes the clipboard.
      if (options.move === undefined) setDocumentClipboard(null);
      await fetchDocuments();
      return true;
    } catch (err) {
      progress.fail({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to paste documents', variant: 'destructive' });
      return false;
    }
  };

  const handleImportDocuments = async (docs: Record<string, unknown>[], contextPath: string): Promise<boolean> => {
    if (!workspaceName) return false;
    try {
      const ids = await importDocumentsToWorkspacePath(workspaceName, contextPath, docs, selectedTreeName, selectedTreeType);
      const success = ids.length > 0;
      if (success) {
        refreshWorkspaceAfterImport(workspaceName, selectedTreeName, contextPath);
        showToast({ title: 'Success', description: `Imported ${docs.length} document(s) to "${contextPath}"` });
      }
      return success;
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to import documents', variant: 'destructive' });
      return false;
    }
  };

  const handlePurgeDocuments = async () => {
    if (!workspace || listedTotalCount === 0 || disablePurgeDocuments || purgePendingRef.current) return;
    const confirmation = window.prompt(`Type PURGE to permanently delete all ${listedTotalCount} matching documents across all pages.`);
    if (confirmation !== 'PURGE') return;
    purgePendingRef.current = true;
    setIsPurgingDocuments(true);
    const progress = showProgress({ title: 'Purging…', description: `${listedTotalCount} matching document(s)` });
    try {
      const result = await purgeWorkspaceDocuments(workspaceName || workspace.id, purgeSelection, listedTotalCount);
      if (result.deleted !== result.requested) {
        progress.fail({ title: 'Purge incomplete', description: `${result.deleted} of ${result.requested} document(s) purged. Refresh and review the remaining results before retrying.` });
      } else {
        progress.done({ title: 'Success', description: `${result.deleted} document(s) purged.` });
      }
    } catch (err) {
      progress.fail({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to purge documents', variant: 'destructive' });
    } finally {
      // Reconcile count conflicts and partial failures as well as success.
      invalidateDocumentCache(workspaceName || workspace.id, selectedTreeName, selectedPath);
      await fetchDocuments({ silent: true });
      purgePendingRef.current = false;
      setIsPurgingDocuments(false);
    }
  };

  const handleSaveAsCanvas = () => openCreateCanvas(selectedPath, true);

  const handleConfirmSaveAsCanvas = async () => {
    if (!workspaceName || !createCanvas || !saveAsCanvasName.trim()) return;
    setSaveAsCanvasLoading(true);
    try {
      const name = saveAsCanvasName.trim();
      const parentPath = createCanvas.parentPath;
      const path = parentPath === '/' ? `/${name}` : `${parentPath}/${name}`;
      const capturedFilters = { ...toolboxState.filters, features: { ...toolboxState.filters.features, allOf: viewAllOf } };
      await createWorkspaceCanvas(workspaceName, path, selectedTreeName, createCanvas.captureView ? {
        metadata: { toolbox: capturedFilters },
        querySpec: {
          features: capturedFilters.features,
          filters: [...buildDatetimeFilters(toolboxState.filters.timeline), ...buildGeoFilters(toolboxState.filters.geo)],
          // Canvas querySpec holds a single query; a refine stack collapses to a
          // combined search string on save (reload runs it as one query).
          query: currentSearchQuery || undefined,
          sort: toolboxState.filters.sort?.sortBy ? toolboxState.filters.sort : null,
        },
      } : {});
      setCreateCanvas(null);
      // Refresh the local tree before navigating so the new node resolves as a
      // canvas — otherwise the page renders generic context/directory controls
      // until the async tree:refresh lands.
      invalidateWorkspaceTreeCache(workspaceName!, selectedTreeName);
      try {
        const res = await getCachedWorkspaceTreeByName(workspaceName!, selectedTreeName, { force: true });
        setTree(res);
      } catch { /* falls back to the tree:refresh event below */ }
      window.dispatchEvent(new CustomEvent('workspace:tree:refresh', { detail: { workspaceName } }));
      navigate(buildWorkspaceUrl(workspaceName!, path, selectedTreeName));
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to create canvas', variant: 'destructive' });
    } finally {
      setSaveAsCanvasLoading(false);
    }
  };

  const handleShareCanvas = async () => {
    if (!workspaceName || selectedNodeType !== 'canvas') return;
    setShareCanvasLoading(true);
    try {
      const share = publicCanvasShare || await createPublicCanvasShare(workspaceName, selectedPath, selectedTreeName);
      setPublicCanvasShare(share);
      const url = `${window.location.origin}${share.url}`;
      await navigator.clipboard?.writeText(url);
      showToast({ title: 'Public canvas link copied', description: url });
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to share canvas', variant: 'destructive' });
    } finally {
      setShareCanvasLoading(false);
    }
  };

  const handleUnshareCanvas = async () => {
    if (!publicCanvasShare) return;
    setShareCanvasLoading(true);
    try {
      await deletePublicCanvasShare(publicCanvasShare.code);
      setPublicCanvasShare(null);
      window.dispatchEvent(new CustomEvent('workspace:tree:refresh', { detail: { workspaceName, treeName: selectedTreeName } }));
      showToast({ title: 'Canvas unshared', description: 'The public link no longer works.' });
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to unshare canvas', variant: 'destructive' });
    } finally {
      setShareCanvasLoading(false);
    }
  };

  const handleDeleteCanvas = async () => {
    if (!workspaceName || selectedNodeType !== 'canvas' || selectedPath === '/') return;

    const name = canvasInfo?.label || selectedPath.split('/').pop() || 'canvas';
    const sharedHint = publicCanvasShare ? ' Its public link will stop working.' : '';
    if (!window.confirm(`Delete canvas "${name}"? This cannot be undone.${sharedHint}`)) return;

    setDeleteCanvasLoading(true);
    try {
      if (publicCanvasShare) {
        await deletePublicCanvasShare(publicCanvasShare.code);
        setPublicCanvasShare(null);
      } else if (selectedNode?.locked) {
        showToast({ title: 'Canvas is locked', description: 'Unlock it before deleting.', variant: 'destructive' });
        return;
      }

      await removeWorkspacePath(workspaceName, selectedPath, false, selectedTreeName);

      const segments = selectedPath.split('/').filter(Boolean);
      segments.pop();
      const parentPath = segments.length ? `/${segments.join('/')}` : '/';

      window.dispatchEvent(new CustomEvent('workspace:tree:refresh', { detail: { workspaceName, treeName: selectedTreeName } }));
      navigate(buildWorkspaceUrl(workspaceName, parentPath, selectedTreeName));
      showToast({ title: 'Canvas deleted', description: `"${name}" was removed.` });
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to delete canvas', variant: 'destructive' });
    } finally {
      setDeleteCanvasLoading(false);
    }
  };

  // Link existing document IDs first. Storage is a source only and its
  // physical placements must never be removed by a pane transfer.
  function controlsFor(side: FocusedPane): SplitControls | undefined {
    if (!workspaceName || !sidePane) return;
    const left = { treeName: selectedTreeName, path: selectedPath };
    const source = side === 'left' ? left : sidePane;
    const target = side === 'left' ? sidePane : left;
    const permissions = splitPermissions(source, target);
    return {
      ...permissions,
      direction: side === 'left' ? 'right' : 'left',
      destination: target.treeName + ':' + target.path,
      async transfer(ids, move) {
        if (!ids.length || !(move ? permissions.canMove : permissions.canLink)) return false;
        const targetType: 'context' | 'directory' = side === 'left' ? sideTreeType : selectedTreeType;
        const folder = target.path === '/' ? target.treeName === 'directory' ? 'Folders' : target.treeName : target.path;
        const description = `${ids.length} ${ids.length === 1 ? 'document' : 'documents'} → ${folder}`;
        const progress = showProgress({ title: move ? 'Moving…' : 'Linking…', description });
        try {
          const ok = await pasteDocumentsToWorkspacePath(workspaceName, target.path, ids, target.treeName, targetType);
          if (!ok) { progress.done(); return false; }
          invalidateDocumentCache(workspaceName, target.treeName, target.path);
          if (move) {
            const sourceType: 'context' | 'directory' = side === 'left' ? selectedTreeType : sideTreeType;
            await removeWorkspaceDocuments(workspaceName, ids, source.path, [], source.treeName, sourceType);
            invalidateDocumentCache(workspaceName, source.treeName, source.path);
          }
          [source, target].forEach(p => window.dispatchEvent(new CustomEvent('workspace:documents:refresh', {
            detail: { workspaceName, path: p.path, treeName: p.treeName },
          })));
          progress.done({ title: move ? 'Moved' : 'Linked', description });
          return true;
        } catch (err) {
          progress.fail({ title: 'Error', description: err instanceof Error ? err.message : 'Transfer failed', variant: 'destructive' });
          return false;
        }
      },
    };
  }

  if (isLoadingWorkspace) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center space-y-2">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto" />
          <p className="text-sm text-muted-foreground">Loading workspace...</p>
        </div>
      </div>
    );
  }

  if (!workspace) {
    return <div className="flex items-center justify-center h-full text-muted-foreground">Workspace not found.</div>;
  }

  const showCanvasGrid = selectedNodeType === 'canvas' && !isLayerView && !!selectedNode;

  const navigationTabs = !showCanvasGrid && !isBackendsPath && nodeForViews ? <ContentViewTabs
    views={contentViews} activeId={activeContentViewId} onSelect={selectContentView} onSave={saveContentViews}
    accentColor={visibleAccentColor(workspace.color)}
    onOpenToSide={(viewId) => { setSidePane({ treeName: selectedTreeName, path: selectedPath, viewId }); setFocusedPane('right'); }}
  /> : undefined;
  const navigationActions = backendTarget || workspace.status !== 'active' ? <>
    {backendTarget && <button type="button" onClick={() => { setUnfiledOnly(!unfiledOnly); setCurrentPage(1); }}
      aria-pressed={unfiledOnly} className={cn('min-h-10 rounded-md border px-2 text-xs', unfiledOnly && 'bg-warning/15 text-warning')}>Unfiled only</button>}
    {workspace.status !== 'active' && <button type="button" onClick={handleStartWorkspace} disabled={isStartingWorkspace}
      className="min-h-10 rounded-md border px-2 text-xs">{isStartingWorkspace ? 'Starting…' : 'Start'}</button>}
  </> : undefined;

  const splitView = layout !== 'strip' && !isLayerView ? {
    active: !!sidePane,
    toggle: () => {
      setSidePane(sidePane ? null : { treeName: isBackendsPath ? 'directory' : 'backends', path: '/' });
      setFocusedPane('left');
    },
  } : undefined;
  const folder = selectedPath === '/' ? tree : selectedNode;
  const folderActions = simplified && workspaceName && !isLayerView && !isBackendsPath && folder && (
    <SimplifiedFolderBar
      key={`${workspaceName}/${selectedTreeName}/${selectedPath}`}
      workspace={workspaceName} tree={selectedTreeName} path={selectedPath}
      folder={folder}
      onNavigate={path => navigate(buildWorkspaceUrl(workspaceName, path, selectedTreeName))}
      onNewCanvas={() => setCreateCanvas({ parentPath: selectedPath, captureView: false })}
    />
  );

  const currentCanvas = backendTrashLocation(selectedTreeName, selectedPath) ? (
    selectedPath === '/Trash' ? <div className="h-full overflow-auto p-4"><TrashPanel workspaceName={workspaceName || workspace.id} /></div> : <BackendTrashBrowser key={workspaceName} workspace={workspaceName || workspace.id} path={selectedPath}
      onNavigate={path => navigate(buildWorkspaceUrl(workspaceName!, path, 'backends'))} />
  ) : (
    <DefaultCanvas
      splitView={splitView}
      folderActions={folderActions}
      navigationTabs={navigationTabs}
      navigationActions={navigationActions}
      onBack={goBack}
      accentColor={visibleAccentColor(workspace.color)}
      // The chip names the ACTUAL tree ('backends', not its 'directory' type).
      urlType={isLayerView ? (selectedTreeType === 'directory' ? `${selectedTreeName}-layer` : 'context-layer') : (selectedNodeType === 'canvas' ? 'canvas' : selectedTreeType === 'directory' ? selectedTreeName : 'context')}
      urlDisplay={urlDisplay}
      contextPath={selectedPath}
      treeName={selectedTreeName}
      workspaceId={workspaceName || workspace.id}
      workspaceLabel={workspace.label || workspace.name}
      workspaceIcon={workspace.icon}
      documentSchema={documentSchema}
      documents={shownDocuments}
      isLoading={isLoadingDocuments}
      totalCount={listedTotalCount}
      currentPage={currentPage}
      pageSize={pageSize}
      onPageChange={setCurrentPage}
      onPageSizeChange={(size) => { setPageSize(size); setCurrentPage(1); }}
      onRemoveDocument={selectedPath !== '/' ? handleRemoveDocument : undefined}
      onDeleteDocument={handleDeleteDocument}
      onDestroyDocument={handleDestroyDocument}
      onRemoveDocuments={selectedPath !== '/' ? handleRemoveDocuments : undefined}
      onDeleteDocuments={handleDeleteDocuments}
      onDestroyDocuments={handleDestroyDocuments}
      onCopyDocuments={handleCopyDocuments}
      onCutDocuments={handleCutDocuments}
      onPasteDocuments={handlePasteDocuments}
      onImportDocuments={isBackendsPath ? undefined : handleImportDocuments}
      frameContent={layout === 'strip'}
      splitControls={controlsFor('left')}
      onBrowseTree={() => openM2Drawer('workspaces', 'detail', workspaceName ?? null)}
      onBrowseWorkspaces={() => openM1Drawer('workspaces')}
      onNavigatePath={(path) => navigate(buildWorkspaceUrl(workspaceName!, path, selectedTreeName))}
      folders={contentFolders}
      onOpenFolder={(p) => navigate(buildWorkspaceUrl(workspaceName!, sanitizeUrlPath(p), selectedTreeName))}
      scope={docScope}
      onScopeChange={setDocScope}
      pastedDocumentIds={clipboard?.documentIds}
      linkTree={tree}
      onPurgeDocuments={isBackendsPath ? undefined : handlePurgeDocuments}
      disablePurgeDocuments={disablePurgeDocuments}
      canvasInfo={canvasInfo ?? undefined}
      isCanvasPinned={isCanvasPinned}
      onTogglePinCanvas={pinAddress ? handleTogglePin : undefined}
      onSaveAsCanvas={tree && selectedNodeType !== 'canvas' && !isLayerView && !isBackendsPath ? handleSaveAsCanvas : undefined}
      onShareCanvas={selectedNodeType === 'canvas' && !isLayerView ? handleShareCanvas : undefined}
      onUnshareCanvas={publicCanvasShare ? handleUnshareCanvas : undefined}
      onDeleteCanvas={selectedNodeType === 'canvas' && !isLayerView ? handleDeleteCanvas : undefined}
      isSharingCanvas={shareCanvasLoading}
      isDeletingCanvas={deleteCanvasLoading}
      isCanvasShared={!!publicCanvasShare}
      isCanvasLocked={!!selectedNode?.locked}
      backendSearchQueries={serverSearchQueries}
      onBackendSearch={handleBackendSearch}
      serverSort={toolboxState.filters.sort}
      onServerSortChange={setSort}
      onRemoveBackendQuery={handleRemoveBackendQuery}
      canSaveChanges={canSaveChanges}
      isSavingChanges={toolboxState.isSaving}
      onSaveChanges={saveFilters}
      contentBanner={queryDebug && queryDebugData
        ? <QueryDebugPanel data={queryDebugData} className="mb-3" />
        : null}
    >
      {/* Single expression on purpose — see the children guard in DefaultCanvas:
          an array of children is truthy even when every element is false. */}
      {showCanvasGrid && selectedNode ? (
        <CanvasGrid
          workspaceId={workspaceName || workspace.id}
          treeName={selectedTreeName}
          path={selectedPath}
          layerId={selectedNode.id}
          querySpec={selectedNode.querySpec}
          metadata={selectedNode.metadata}
          isLocked={!!selectedNode.locked}
          // Only override the widget fetch while previewing dirty toolbox
          // filters; a clean canvas keeps the default server-composed read.
          fetchDocuments={toolboxState.isDirty ? canvasFetchDocuments : undefined}
        />
      ) : !isBackendsPath && activeContentView.kind === 'columns' ? (
        <SchemaColumnsBoard
          documents={shownDocuments}
          workspaceId={workspaceName || workspace.id}
          columns={activeContentView.columns ?? []}
          onColumnsChange={(columns) => saveContentViews(
            contentViews.map(v => (v.id === activeContentView.id ? { ...v, columns } : v)),
          )}
        />
      ) : !isBackendsPath && activeContentView.kind === 'app' && activeContentView.app && activeContentView.app !== 'notes' ? (
        <ContentAppView
          app={activeContentView.app}
          workspaceId={workspaceName || workspace.id}
          treeName={selectedTreeName}
          path={selectedPath}
        />
      ) : null}
    </DefaultCanvas>
  );

  const rightSheet = sidePane && workspaceName && (
    <SideWorkspaceCanvas
      workspaceName={workspaceName}
      workspaceLabel={workspace.label || workspace.name}
      workspaceIcon={workspace.icon}
      pane={sidePane}
      treeType={sideTreeType}
      isFocused={focusedPane === 'right'}
      onFocus={() => setFocusedPane('right')}
      splitControls={controlsFor('right')}
      detached={!!splitHost}
      onSwitchTree={layout !== 'strip' ? treeName => setSidePane({ treeName, path: '/' }) : undefined}
      onNavigate={(path) => setSidePane(prev => (prev ? { ...prev, path, viewId: undefined } : prev))}
      onClose={() => {
        setSidePane(null);
        setFocusedPane('left');
      }}
    />
  );

  return (
    <WorkspaceAreaMenu workspaceId={workspaceName || workspace.id} treeName={selectedTreeName} path={selectedPath} headerOnly className="relative flex flex-col h-full min-h-0">
      {/* Background work of this workspace, stacked in one corner. */}
      <div className="pointer-events-none absolute bottom-5 right-5 z-50 flex w-72 max-w-[calc(100vw-2.5rem)] flex-col gap-2 [&>*]:pointer-events-auto">
        <StorageScanIndicator key={`scan:${workspace.id}`} workspaceId={workspace.id} workspaceName={workspace.label || workspace.name} />
        <ManifestSnapshotIndicator key={`manifest:${workspace.id}`} workspaceId={workspace.id} workspaceName={workspace.label || workspace.name} />
      </div>
      {backendTrashLocation(selectedTreeName, selectedPath) && <CanvasAddressBar
        splitView={splitView}
        workspace={workspace.label || workspace.name} workspaceIcon={workspace.icon} tree={selectedTreeName} path={selectedPath}
        onBack={goBack} onBrowseTree={() => openM2Drawer('workspaces', 'detail', workspaceName || workspace.id)}
        onBrowseWorkspaces={() => openM1Drawer('workspaces')}
        onNavigatePath={path => navigate(buildWorkspaceUrl(workspaceName!, path, selectedTreeName))}
        accentColor={visibleAccentColor(workspace.color)}
      />}

      {createCanvas && (
        <div className="shrink-0 px-2 pt-2">
          <FormPanel title="New canvas" onClose={() => setCreateCanvas(null)}>
            <form
              onSubmit={(e) => { e.preventDefault(); handleConfirmSaveAsCanvas(); }}
              className="space-y-4"
            >
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <label htmlFor="canvas-name" className="mb-1 block text-sm font-medium">Name</label>
                  <input
                    id="canvas-name"
                    className="w-full rounded-md border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
                    placeholder="Canvas name…"
                    value={saveAsCanvasName}
                    onChange={e => setSaveAsCanvasName(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Escape') setCreateCanvas(null); }}
                    autoFocus
                  />
                </div>
                <div>
                  <span className="mb-1 block text-sm font-medium">Parent path</span>
                  <div className="flex h-10 items-center rounded-md bg-muted px-3 font-mono text-sm text-muted-foreground">
                    {createCanvas.parentPath === '/' ? '/' : createCanvas.parentPath}
                  </div>
                </div>
              </div>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={createCanvas.captureView}
                  onChange={e => setCreateCanvas({ ...createCanvas, captureView: e.target.checked })}
                />
                <span>
                  Capture the current view
                  <span className="block text-xs text-muted-foreground">
                    Freezes the active filters, search and sort into the canvas.
                  </span>
                </span>
              </label>
              <div className="flex gap-2">
                <Button type="submit" disabled={!saveAsCanvasName.trim() || saveAsCanvasLoading}>
                  {saveAsCanvasLoading ? 'Creating…' : 'Create canvas'}
                </Button>
                <Button type="button" variant="outline" onClick={() => setCreateCanvas(null)}>Cancel</Button>
              </div>
            </form>
          </FormPanel>
        </div>
      )}

      {/* Canvas — dual-pane is pure local focus; the left pane stays URL-bound,
          the right is self-contained, so switching focus never refetches. */}
      {/* data-canvas-panes / data-canvas-pane: hooks for the strip layout,
          which flattens this framing (its card already frames the page). */}
      <div data-canvas-panes className="flex-1 min-h-0 flex gap-2">
        <div
          data-canvas-pane
          data-focused={!!sidePane && focusedPane === 'left'}
          className={cn(
            'flex-1 min-w-0 bg-background overflow-hidden',
            sidePane && !splitHost && (focusedPane === 'left' ? 'ring-2 ring-primary' : 'ring-1 ring-primary/20'),
          )}
          onPointerDownCapture={() => setFocusedPane('left')}
          onFocusCapture={() => setFocusedPane('left')}
        >
          {currentCanvas}
        </div>
        {rightSheet && (splitHost ? createPortal(rightSheet, splitHost) : rightSheet)}
      </div>

    </WorkspaceAreaMenu>
  );
}

function findTreeNode(root: TreeNode | null, path: string): TreeNode | null {
  if (!root || path === '/') return root;
  let node: TreeNode | null = root;
  for (const segment of path.split('/').filter(Boolean)) {
    node = node?.children?.find(child => child.name === segment) ?? null;
    if (!node) return null;
  }
  return node;
}

function SideWorkspaceCanvas({
  workspaceName,
  workspaceLabel,
  workspaceIcon,
  pane,
  treeType,
  isFocused = false,
  onFocus,
  splitControls,
  detached,
  onSwitchTree,
  onNavigate,
  onClose,
}: {
  workspaceName: string;
  workspaceLabel: string;
  workspaceIcon?: string | null;
  pane: WorkspaceSidePane;
  treeType: 'context' | 'directory';
  isFocused?: boolean;
  onFocus: () => void;
  splitControls?: SplitControls;
  detached: boolean;
  onSwitchTree?: (tree: string) => void;
  // Folder rows re-point the pane at another path of the same tree.
  onNavigate?: (path: string) => void;
  onClose?: () => void;
}) {
  const { openM1Drawer, openM2Drawer } = useMenu();
  const { showToast, showProgress } = useToast();
  const [tree, setTree] = useState<TreeNode | null>(null);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const selectedNode = findTreeNode(tree, pane.path);
  const isCanvas = selectedNode?.type === 'canvas';
  const paneFolders = useMemo<FolderEntry[]>(() => folderEntriesForPath(tree, pane.path), [tree, pane.path]);
  // Tab pinned side-by-side: resolve the named view from the layer metadata.
  // Board edits stay read-only here — the primary pane owns persistence.
  const paneView = pane.viewId
    ? viewsFromLayerMetadata(selectedNode?.metadata).find((v) => v.id === pane.viewId) ?? null
    : null;
  const urlDisplay = `${workspaceName}://${pane.path === '/' ? '' : pane.path.replace(/^\//, '')}`;

  const documentSchema = contentViewSchema(paneView);
  const { state: { filters: { features } } } = useToolbox();
  const filtersKey = JSON.stringify([documentSchema, features]);
  const request = useRef(0);
  const scope = JSON.stringify([workspaceName, pane.treeName, pane.path, filtersKey]);
  const [previousScope, setPreviousScope] = useState(scope);
  if (scope !== previousScope) {
    setPreviousScope(scope);
    setCurrentPage(1);
    setDocuments([]);
    setTotalCount(0);
  }
  const fetchPaneDocuments = useCallback(async () => {
    const seq = ++request.current;
    if (backendTrashLocation(pane.treeName, pane.path)) { setDocuments([]); setTotalCount(0); setIsLoading(false); return; }
    const cacheKey = documentKey(workspaceName, pane.treeName, pane.path, currentPage, pageSize, '', filtersKey);
    const cached = documentCache.get(cacheKey);
    if (cached) {
      setIsLoading(false);
      setDocuments(cached.documents);
      setTotalCount(cached.totalCount);
      return;
    }
    setIsLoading(true);
    try {
      const allOf = documentSchema ? [...features.allOf, documentSchema] : features.allOf;
      const response = await getWorkspaceDocuments(workspaceName, pane.path, allOf, {
        anyOf: features.anyOf,
        noneOf: features.noneOf,
        limit: pageSize,
        page: currentPage,
        treeName: pane.treeName,
        treeType,
      });
      if (seq !== request.current) return;
      const nextDocuments = (response.payload as Document[]) || [];
      const nextTotalCount = response.totalCount || response.count || 0;
      setDocuments(nextDocuments);
      setTotalCount(nextTotalCount);
      documentCache.set(cacheKey, { documents: nextDocuments, totalCount: nextTotalCount });
    } catch (err) {
      if (seq !== request.current) return;
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to fetch side pane documents', variant: 'destructive' });
      setDocuments([]);
      setTotalCount(0);
    } finally {
      if (seq === request.current) setIsLoading(false);
    }
  }, [workspaceName, pane.path, pane.treeName, treeType, pageSize, currentPage, showToast, documentSchema, features, filtersKey]);

  useEffect(() => {
    let cancelled = false;
    let requestSeq = 0;
    let hasTree = false;
    const loadTree = (force = false) => {
      const seq = ++requestSeq;
      if (force) invalidateWorkspaceTreeCache(workspaceName, pane.treeName);
      getCachedWorkspaceTreeByName(workspaceName, pane.treeName)
        .then(res => { if (!cancelled && seq === requestSeq) { hasTree = true; setTree(res); } })
        .catch(() => { if (!cancelled && seq === requestSeq && !hasTree) setTree(null); });
    };

    loadTree(false);

    const onTreeRefresh = (event: Event) => {
      const detail = (event as CustomEvent<TreeRefreshDetail>).detail;
      if (detail?.workspaceName && detail.workspaceName !== workspaceName) return;
      if (detail?.treeName && detail.treeName !== pane.treeName) return;
      loadTree(!detail?.cacheInvalidated);
    };

    window.addEventListener('workspace:tree:refresh', onTreeRefresh);
    return () => {
      cancelled = true;
      window.removeEventListener('workspace:tree:refresh', onTreeRefresh);
    };
  }, [workspaceName, pane.treeName]);

  useEffect(() => {
    const pending = request.current;
    queueMicrotask(() => {
      if (request.current === pending) void fetchPaneDocuments();
    });
    return () => { request.current += 1; };
  }, [fetchPaneDocuments]);

  useEffect(() => {
    const onRefresh = (event: Event) => {
      const detail = (event as CustomEvent).detail as { workspaceName?: string; path?: string; treeName?: string } | undefined;
      if (detail?.workspaceName && detail.workspaceName !== workspaceName) return;
      invalidateRefreshTarget(workspaceName, detail);
      if (!eventTouchesView(documentRefreshScope(detail), { tree: pane.treeName, kind: treeType, path: pane.path })) return;
      invalidateDocumentCache(workspaceName, pane.treeName, pane.path);
      fetchPaneDocuments();
    };
    window.addEventListener('workspace:documents:refresh', onRefresh);
    return () => window.removeEventListener('workspace:documents:refresh', onRefresh);
  }, [fetchPaneDocuments, workspaceName, pane.treeName, pane.path, treeType]);

  const clipboard = useDocumentClipboard(workspaceName);
  const pastePaneDocuments = useCallback(async (path: string, documentIds: number[], options: DocumentPasteOptions = {}) => {
    // "Link to…" targets an explicit tree; a plain paste targets this pane's tree.
    const targetTreeName = options.targetTreeName ?? pane.treeName;
    const targetTreeType = options.targetTreeType ?? treeType;
    const move = options.move ?? clipboard?.operation === 'cut';
    const sourcePath = options.sourcePath || clipboard?.sourcePath;
    const sourceTreeName = options.sourceTreeName || clipboard?.sourceTreeName;
    const progress = showProgress({ title: move ? 'Moving…' : 'Pasting…', description: `${documentIds.length} document(s) → "${path}"` });
    try {
      const summary = await pasteDocuments(workspaceName, { treeName: targetTreeName, treeType: targetTreeType, path }, documentIds, { move, sourcePath, sourceTreeName });
      invalidateDocumentCache(workspaceName, targetTreeName, path);
      if (move && sourcePath && sourceTreeName) invalidateDocumentCache(workspaceName, sourceTreeName, sourcePath);
      progress.done({ title: 'Success', description: summary });
      // A drag-and-drop or "Link to…" names its own source; only a clipboard
      // paste consumes the clipboard.
      if (options.move === undefined) setDocumentClipboard(null);
      await fetchPaneDocuments();
      return true;
    } catch (err) {
      progress.fail({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to paste documents', variant: 'destructive' });
      return false;
    }
  }, [workspaceName, pane.treeName, treeType, fetchPaneDocuments, showProgress, clipboard]);

  // Remove / delete / destroy, scoped to this pane's own path + tree.
  const refreshPane = useCallback(() => {
    invalidateDocumentCache(workspaceName, pane.treeName, pane.path);
    fetchPaneDocuments();
  }, [workspaceName, pane.treeName, pane.path, fetchPaneDocuments]);

  const removeDocs = useCallback(async (ids: number[]) => {
    const progress = showProgress({ title: 'Removing…', description: `${ids.length} document(s) from "${pane.path}"` });
    try {
      await removeWorkspaceDocuments(workspaceName, ids, pane.path, [], pane.treeName, treeType);
      refreshPane();
      progress.done({ title: 'Removed', description: `${ids.length} document(s) removed from "${pane.path}"` });
    } catch (err) {
      progress.fail({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to remove documents', variant: 'destructive' });
    }
  }, [workspaceName, pane.path, pane.treeName, treeType, refreshPane, showProgress]);

  const deleteDocs = useCallback(async (ids: number[]) => {
    const progress = showProgress({ title: 'Deleting…', description: `${ids.length} document(s)` });
    try {
      await deleteWorkspaceDocuments(workspaceName, ids, pane.path, [], pane.treeName, treeType);
      refreshPane();
      progress.done({ title: 'Deleted', description: `${ids.length} document(s) deleted.` });
    } catch (err) {
      progress.fail({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to delete documents', variant: 'destructive' });
    }
  }, [workspaceName, pane.path, pane.treeName, treeType, refreshPane, showProgress]);

  const destroyDocs = useCallback(async (ids: number[]) => {
    const progress = showProgress({ title: 'Destroying…', description: `${ids.length} document(s) and their backend copies` });
    try {
      const result = await destroyWorkspaceDocuments(workspaceName, ids);
      if (result.failed?.length && !result.successful?.length) {
        progress.fail({ title: 'Error', description: result.failed[0].reason, variant: 'destructive' });
        return;
      }
      refreshPane();
      const description = `${result.successful?.length ?? 0} document(s) destroyed${result.failed?.length ? ` · ${result.failed.length} failed` : ''}.`;
      if (result.failed?.length) progress.fail({ title: 'Destroy incomplete', description, variant: 'destructive' });
      else progress.done({ title: 'Destroyed', description });
    } catch (err) {
      progress.fail({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to destroy documents', variant: 'destructive' });
    }
  }, [workspaceName, refreshPane, showProgress]);

  return (
    <div data-canvas-pane data-focused={isFocused}
      className={cn(
        'relative flex flex-col flex-1 min-w-0 overflow-hidden bg-background',
        !detached && 'rounded-(--sheet-radius) border',
        !detached && isFocused && 'ring-2 ring-inset ring-primary',
      )}
      onPointerDownCapture={onFocus}
      onFocusCapture={onFocus}
    >
      <div className="flex shrink-0 items-center gap-2 border-b px-3 py-1.5 text-xs font-medium">
        {onSwitchTree && ['directory', 'backends'].includes(pane.treeName) ? (
          <div className="flex items-center gap-1 rounded-lg bg-muted p-0.5" role="group" aria-label="Right pane location">
            {(['directory', 'backends'] as const).map(name => (
              <button key={name} type="button" aria-pressed={name === pane.treeName}
                onClick={() => { if (name !== pane.treeName) onSwitchTree(name); }}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-muted-foreground hover:text-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm">
                {name === 'directory' ? <Folder className="size-4" /> : <HardDrive className="size-4" />}
                {name === 'directory' ? 'Folders' : 'Storage'}
              </button>
            ))}
          </div>
        ) : <span className="truncate">{paneView?.name || pane.treeName}</span>}
        <span className="flex-1" />
        {onClose && <button type="button" onClick={onClose} aria-label="Close split view" title="Close split view"
          className="rounded-md p-2 text-muted-foreground hover:bg-accent hover:text-foreground"><X className="size-4" /></button>}
      </div>
      <WorkspaceAreaMenu workspaceId={workspaceName} treeName={pane.treeName} path={pane.path}
        headerOnly readOnly addressUrl={buildWorkspaceUrl(workspaceName, pane.path, pane.treeName)} className="min-h-0 flex-1">
        {backendTrashLocation(pane.treeName, pane.path) ? pane.path === '/Trash' ? <div className="h-full overflow-auto p-4"><TrashPanel workspaceName={workspaceName} /></div> : <BackendTrashBrowser workspace={workspaceName} path={pane.path} onNavigate={onNavigate || (() => {})} /> : <DefaultCanvas
        frameContent={false}
        onBack={pane.path !== '/' ? () => onNavigate?.(pane.path.slice(0, pane.path.lastIndexOf('/')) || '/') : undefined}
        onBrowseWorkspaces={() => openM1Drawer('workspaces')}
        onBrowseTree={() => openM2Drawer('workspaces', 'detail', workspaceName)}
        urlType={isCanvas ? 'canvas' : (treeType === 'directory' ? pane.treeName : 'context')}
        urlDisplay={urlDisplay}
        contextPath={pane.path}
        treeName={pane.treeName}
        workspaceId={workspaceName}
        workspaceLabel={workspaceLabel}
        workspaceIcon={workspaceIcon}
        documentSchema={documentSchema}
        documents={documents}
        isLoading={isLoading}
        totalCount={totalCount}
        currentPage={currentPage}
        pageSize={pageSize}
        onPageChange={setCurrentPage}
        onPageSizeChange={(size) => { setPageSize(size); setCurrentPage(1); }}
        onRemoveDocument={pane.path !== '/' ? (id) => removeDocs([id]) : undefined}
        onRemoveDocuments={pane.path !== '/' ? removeDocs : undefined}
        onDeleteDocument={(id) => deleteDocs([id])}
        onDeleteDocuments={deleteDocs}
        onDestroyDocument={(id) => destroyDocs([id])}
        onDestroyDocuments={destroyDocs}
        onCopyDocuments={(documentIds) => setDocumentClipboard({ workspaceName, documentIds, operation: 'copy', sourcePath: pane.path, sourceTreeName: pane.treeName })}
        onCutDocuments={(documentIds) => setDocumentClipboard({ workspaceName, documentIds, operation: 'cut', sourcePath: pane.path, sourceTreeName: pane.treeName })}
        onPasteDocuments={pastePaneDocuments}
        splitControls={splitControls}
        pastedDocumentIds={clipboard?.documentIds}
        linkTree={tree}
        folders={paneFolders}
        onOpenFolder={onNavigate}
        onNavigatePath={onNavigate}
        canvasInfo={isCanvas ? {
          label: selectedNode?.label,
          description: selectedNode?.description,
          color: selectedNode?.color,
        } : undefined}
      >
        {paneView?.kind === 'columns' ? (
          <SchemaColumnsBoard
            documents={documents}
            workspaceId={workspaceName}
            columns={paneView.columns ?? []}
            onColumnsChange={() => {}}
            readOnly
          />
        ) : paneView?.kind === 'app' && paneView.app && paneView.app !== 'notes' ? (
          <ContentAppView
            app={paneView.app}
            workspaceId={workspaceName}
            treeName={pane.treeName}
            path={pane.path}
          />
        ) : null}
      </DefaultCanvas>}
      </WorkspaceAreaMenu>
    </div>
  );
}
