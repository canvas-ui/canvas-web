import { selectTreeRange, topLevelTreeSelection } from '@/lib/tree-selection'
import { useLongPressContextMenu } from '@/hooks/use-long-press-context-menu'
/**
 * MenuTreeView — card-style tree for M2 panels.
 * Supports full tree operations via context-menu: new folder (inline),
 * rename, remove, copy/cut/paste, lock/unlock layer, show layer content,
 * merge/subtract layers. Ctrl/⌘-click to multi-select source + targets.
 */
import { useState, useCallback, useRef, useEffect } from 'react'
import {
  ChevronRight, ChevronDown,
  Plus, Trash2, RotateCcw, Edit2, Copy, Scissors, Clipboard,
  Layers, LayoutDashboard, MoreHorizontal, Lock, Unlock, Eye, Share2, Palette, RefreshCw,
  FolderSymlink, FolderTree, ArrowDownToLine, ArrowUpFromLine, HardDrive, Download, Pin, PinOff, FolderSync, NotebookPen } from 'lucide-react'
import { Icon } from '@iconify/react'
import { cn, isCoarsePointer } from '@/lib/utils'
import { backendTrashLocation } from '@/lib/backend-trash'
import { isSameDocumentFolder, type DocumentDragPayload } from '@/lib/document-drag'
import type { TreeNode, LayerMetadata } from '@/types/workspace'
import {
  getLayerStyle, mergeLayerStyle, DEFAULT_FOLDER_ICON, DEFAULT_CANVAS_ICON,
  type LayerStyle,
} from '@/lib/layer-style'
import { LayerIconPicker } from './LayerIconPicker'
import { ContextMenuShell } from '@/components/common/context-menu-shell'
import { MenuItem, MenuLabel, MenuNote, MenuSeparator, SubMenu } from '@/components/common/context-menu'
import { isTextInteraction, matchesShortcut } from '@/components/common/action-menu'
import { findTreeNodeByPath, backendRemovalTarget, isStaleBackendRoot, imapFolderTarget, treeTypeForName, type Backend } from '@/services/workspace'
import type { DocumentPasteSource } from '@/services/document-paste'
import { isFileDrag } from '@/components/toolbox/add/dropped-files'
import { uploadDroppedFiles } from '@/components/toolbox/add/upload-manager'
import { useTreeAccordion } from '@/lib/tree-style'
import { onAccentTextClass } from '@/utils/color'
import { INSERT_KINDS, type InsertKind } from '@/components/common/insert-kinds'
import { buildPath, nodeMatchesSearch } from './tree-picker-utils'

// ─── Types ───────────────────────────────────────────────────────────────────

export interface MenuTreeViewProps {
  root: TreeNode | null
  expansionState?: Map<string, boolean>
  workspaceId?: string
  treeName?: string
  // The dedicated backends tree: read-only mirror of backend storage. Gates
  // resync / purge / destroy actions and disables generic tree mutations
  // (except real folder ops on writable file backends).
  isBackendsTree?: boolean
  onRestoreTrash?: (path: string) => Promise<void>
  onDiscardTrash?: (path: string) => Promise<void>
  selectedPath: string
  pendingPath?: string | null
  onSelect: (path: string) => void
  isLoading?: boolean
  readOnly?: boolean
  rootLabel?: string
  contentPath?: string | null
  onShowContent?: (path: string, layerId?: string) => void
  onOpenToSide?: (path: string, treeName: string) => void
  // Alt+click on a node (strip layout: open as a second canvas to the right).
  onAltSelect?: (path: string) => void
  onInsertPath?: (path: string, autoCreateLayers?: boolean) => Promise<boolean>
  // Canvases are created through the content-area form (it carries the view
  // capture and needs the room); the tree only points at the parent path.
  onNewCanvas?: (parentPath: string) => void
  // "New ›" in the context menu: open the add panel for this kind at the path.
  onAddDocument?: (path: string, kind: InsertKind) => void
  onRemovePath?: (path: string, recursive?: boolean, purge?: boolean, destroy?: boolean) => Promise<boolean>
  onRenamePath?: (fromPath: string, newName: string) => Promise<boolean>
  onMovePath?: (from: string, to: string, recursive?: boolean, sourceTreeName?: string, targetTreeName?: string, options?: { mergeDown?: boolean }) => Promise<boolean>
  onCopyPath?: (from: string, to: string, recursive?: boolean, sourceTreeName?: string, targetTreeName?: string) => Promise<boolean>
  onImportDocuments?: (path: string) => Promise<void>
  onExportDocuments?: (path: string) => Promise<void>
  onExportSubtree?: (path: string) => Promise<void>
  onImportSubtree?: (path: string) => Promise<void>
  onShareCanvas?: (path: string) => Promise<void>
  onLockLayer?: (layerId: string) => Promise<boolean>
  canResyncBackend?: (path: string) => boolean
  onResyncBackend?: (backendName: string) => Promise<boolean>
  // Placement, started from a folder. `onFileInto` files what arrives in the
  // folder into tree folders as well. `onStoreOnBackend` gives it storage: a
  // tree folder is kept on a backend, a backend folder is copied to another
  // backend. `onDownloadRule` (tree folders) fetches what links filed there
  // point at.
  onFileInto?: (path: string) => void
  onStoreOnBackend?: (path: string) => void
  onFolderRule?: (path: string) => void
  onDownloadRule?: (path: string) => void
  // The "Mirror to" and "Copy to" rows of a tree folder (FolderStorageMenu),
  // for hosts that know the workspace. `close` closes the menu.
  renderStorageMenu?: (path: string, close: () => void) => React.ReactNode
  // Virtual trees only: title for the sync badge on nodes covered by an
  // enabled storage policy (e.g. "Mirrored to workspace:home:Invoices");
  // null/undefined = no badge.
  policyBadgeFor?: (path: string) => string | null
  // Writable file-backend folder ops (real fs dirs under /file/<addr> in the
  // backends tree).
  onCreateBackendFolder?: (parentPath: string, name: string) => Promise<boolean>
  onRenameBackendFolder?: (path: string, newName: string) => Promise<boolean>
  onDeleteBackendFolder?: (path: string) => Promise<boolean>
  onUnlockLayer?: (layerId: string, lockBy?: string) => Promise<boolean>
  onDestroyLayer?: (layerId: string) => Promise<boolean>
  onMergeLayer?: (layerId: string, targetLayers: string[]) => Promise<unknown>
  onSubtractLayer?: (layerId: string, targetLayers: string[]) => Promise<unknown>
  // Path-scoped: leaf layer of `path` → its ancestors on that path. Context
  // trees only; source/targets are derived server-side so they can't be
  // swapped by clicking in the wrong order.
  onMergeDown?: (path: string) => Promise<unknown>
  onSubtractDown?: (path: string) => Promise<unknown>
  onUpdateNode?: (path: string, updates: { metadata?: LayerMetadata }) => Promise<boolean>
  // Workspace pins (task containers): the menu shows Pin / Unpin for any
  // folder when both are given. `isPathPinned` decides which one.
  isPathPinned?: (path: string) => boolean
  onTogglePin?: (path: string, node: TreeNode) => Promise<void>
  /** Edit the folder's label, description and instructions for agents. */
  onEditFolder?: (path: string) => void
  searchQuery?: string
  pastedDocumentIds?: number[]
  onPasteDocuments?: (path: string, documentIds: number[], source?: DocumentPasteSource) => Promise<boolean>
  // Backends tree only: mirror-root paths with a resync scan in flight — their
  // nodes get a spinner badge.
  backends?: Backend[]
  resyncingPaths?: Set<string>
}

type ClipboardMode = 'copy' | 'cut'
type Clip = { mode: ClipboardMode; path: string; treeName: string }
type LayerRef = { path: string; id: string }

const TREE_BRANCH_GUTTER = 22
// Accordion style (lib/tree-style): fixed row height so open parents can stack
// as sticky headers at `depth * ACCORDION_ROW_H`. Capped — four stuck rows is
// already 176px of a phone viewport.
const ACCORDION_ROW_H = 44
const ACCORDION_STICKY_DEPTH = 4

// Backends-tree nodes follow the anchor-first grammar:
//   /workspace/<store>/<sub…>        workspace-anchored file stores (→ address workspace:<store>)
//   /device/<device>/<mount>/<sub…>  device-anchored fs mounts (→ address <mount>)
//   /<driver>/<address>/<sub…>       connectors (imap, s3, …)
// A writable file backend's tree node yields { address, key }; key '' = the
// backend root (children can be created, but it can't be renamed or deleted).
// Both helpers only apply inside the backends tree (isBackendsTree); the
// legacy /file/<address> form is kept for un-migrated trees.
function fileBackendTarget(path: string, isBackendsTree: boolean): { address: string; key: string } | null {
  if (!isBackendsTree) return null
  const parts = String(path || '').split('/').filter(Boolean)
  if (parts[0] === 'workspace' && parts[1] === 'git') return null
  if (parts[0] === 'workspace' && parts.length >= 2) return { address: `workspace:${parts[1]}`, key: parts.slice(2).join('/') }
  if (parts[0] === 'device' && parts.length >= 3) return { address: parts[2], key: parts.slice(3).join('/') }
  if (parts[0] === 'file' && parts.length >= 2) return { address: parts[1], key: parts.slice(2).join('/') }
  return null
}

// Documents dragged/pasted into the backends tree need a backend that can
// take them: mail folders (an IMAP move on the server) and file backend
// folders (the bytes are copied or moved there). Every other tree takes them
// anywhere (a link).
function acceptsDocuments(path: string, isBackendsTree: boolean): boolean {
  return !isBackendsTree || imapFolderTarget(path) !== null || fileBackendTarget(path, true) !== null
}

// OS files can be dropped on any folder of a context/directory tree and on
// file backend folders.
function acceptsFiles(path: string, isBackendsTree: boolean): boolean {
  return !isBackendsTree || fileBackendTarget(path, true) !== null
}

const isDocumentDrag = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('application/json')

function backendNameForPath(path: string, isBackendsTree: boolean): string | null {
  if (!isBackendsTree) return null
  const parts = String(path || '').split('/').filter(Boolean)
  if (parts[0] === 'workspace' && parts[1] === 'git') return parts[2] || null
  if (parts[0] === 'workspace' && parts.length >= 2) return `workspace:${parts[1]}`
  if (parts[0] === 'device') return parts.length >= 3 ? parts[2] : null
  return parts.length >= 2 ? parts[1] : null // /imap/<account>, legacy /file/<address>
}

// ─── Context menu ─────────────────────────────────────────────────────────────

interface CtxMenuProps {
  x: number; y: number
  node: TreeNode
  path: string
  isBackendsTree: boolean
  isDirectoryTree: boolean
  backends?: Backend[]
  onClose: () => void
  onShowContent?: (path: string, layerId?: string) => void
  onOpenToSide?: (path: string) => void
  sourceLayer: LayerRef | null
  targetLayers: Map<string, string>
  clipboard: Clip | null
  onStartInlineCreate: (parentPath: string) => void
  onChangeIcon?: () => void
  onNewCanvas?: (parentPath: string) => void
  onAddDocument?: MenuTreeViewProps['onAddDocument']
  onShareCanvas?: MenuTreeViewProps['onShareCanvas']
  onImportDocuments?: MenuTreeViewProps['onImportDocuments']
  onExportDocuments?: MenuTreeViewProps['onExportDocuments']
  onExportSubtree?: MenuTreeViewProps['onExportSubtree']
  onImportSubtree?: MenuTreeViewProps['onImportSubtree']
  onRemove?: MenuTreeViewProps['onRemovePath']
  onRename?: MenuTreeViewProps['onRenamePath']
  onLock?: MenuTreeViewProps['onLockLayer']
  onUnlock?: MenuTreeViewProps['onUnlockLayer']
  onDestroy?: MenuTreeViewProps['onDestroyLayer']
  onMerge?: MenuTreeViewProps['onMergeLayer']
  onSubtract?: MenuTreeViewProps['onSubtractLayer']
  onMergeDown?: MenuTreeViewProps['onMergeDown']
  onSubtractDown?: MenuTreeViewProps['onSubtractDown']
  canResyncBackend?: MenuTreeViewProps['canResyncBackend']
  onResyncBackend?: MenuTreeViewProps['onResyncBackend']
  onFileInto?: MenuTreeViewProps['onFileInto']
  onStoreOnBackend?: MenuTreeViewProps['onStoreOnBackend']
  onFolderRule?: MenuTreeViewProps['onFolderRule']
  onDownloadRule?: MenuTreeViewProps['onDownloadRule']
  renderStorageMenu?: MenuTreeViewProps['renderStorageMenu']
  onRenameBackendFolder?: MenuTreeViewProps['onRenameBackendFolder']
  onRestoreTrash?: MenuTreeViewProps['onRestoreTrash']
  onDiscardTrash?: MenuTreeViewProps['onDiscardTrash']
  onDeleteBackendFolder?: MenuTreeViewProps['onDeleteBackendFolder']
  onCopy: (path: string) => void
  onCut: (path: string) => void
  onPaste: (target: string) => Promise<void>
  pastedDocumentIds?: number[]
  onPasteDocuments?: (path: string, documentIds: number[], source?: DocumentPasteSource) => Promise<boolean>
  isPinned?: boolean
  onTogglePin?: () => Promise<void>
  onEditFolder?: () => void
}

function CtxMenu({
  x, y, node, path, isBackendsTree, isDirectoryTree, backends, onClose, onShowContent, onOpenToSide,
  sourceLayer, targetLayers, clipboard,
  onStartInlineCreate, onChangeIcon, onNewCanvas, onAddDocument, onShareCanvas, onRemove, onRename,
  onExportSubtree, onImportSubtree, onImportDocuments, onExportDocuments,
  onLock, onUnlock, onDestroy, onMerge, onSubtract, onMergeDown, onSubtractDown, onResyncBackend, canResyncBackend,
  onFileInto, onStoreOnBackend, onFolderRule, onDownloadRule, renderStorageMenu,
  onRenameBackendFolder, onDeleteBackendFolder, onRestoreTrash, onDiscardTrash,
  onCopy, onCut, onPaste,
  pastedDocumentIds, onPasteDocuments,
  isPinned, onTogglePin, onEditFolder,
}: CtxMenuProps) {

  // "New ›" entries: a folder, database documents in context/directory trees,
  // files on writable file backends, a canvas. Message is not filed by path.
  const newKinds: InsertKind[] = !onAddDocument ? []
    : isBackendsTree ? (fileBackendTarget(path, true) ? ['plaintext', 'file'] : [])
      : ['note', 'link', 'todo', 'event', 'identity', 'sketch', 'file', 'existing']
  const newEntries = INSERT_KINDS.filter(k => newKinds.includes(k.kind))
  const canNewCanvas = !!onNewCanvas && !isBackendsTree
  // Not inside the read-only backends tree, except under a writable file
  // backend, where it creates a real directory (the server mirrors it).
  const canNewFolder = !isBackendsTree || !!fileBackendTarget(path, isBackendsTree)

  const canMergeSubtract = sourceLayer && targetLayers.size > 0 && sourceLayer.path === path
  // Root has no bitmap, canvases are views, top-level paths have no ancestors.
  const canPathBitmapOps = !isBackendsTree && (onMergeDown || onSubtractDown)
    && path !== '/' && node.type !== 'canvas' && path.split('/').filter(Boolean).length > 1
  const hasLayerSel = sourceLayer && targetLayers.size > 0 && (
    sourceLayer.path === path || targetLayers.has(path)
  )

  const run = async (fn: () => Promise<void> | void) => {
    onClose()
    try { await fn() } catch (err) { alert(err instanceof Error ? err.message : String(err)) }
  }
  const item = (icon: React.ReactNode, label: string, fn: () => Promise<void> | void, danger = false) => (
    <MenuItem key={label} icon={icon} label={label} danger={danger} onSelect={() => run(fn)} />
  )
  const ICON = 'h-3 w-3 shrink-0'
  const name = node.label || node.name

  if (isBackendsTree && node.metadata?.backendTrash) return (
    <ContextMenuShell x={x} y={y} onClose={onClose} className="min-w-44 rounded-md border bg-popover p-1 shadow-elevation-3">
      {onShowContent && item(<Trash2 className={ICON} />, 'Open Trash', () => onShowContent(path))}
      {path !== '/Trash' && onRestoreTrash && item(<RotateCcw className={ICON} />, 'Restore original paths', () => onRestoreTrash(path))}
      {path !== '/Trash' && onDiscardTrash && item(<Trash2 className={ICON} />, 'Empty Trash', () => onDiscardTrash(path), true)}
    </ContextMenuShell>
  )

  const isFolder = node.type !== 'canvas'
  const backendFolder = isBackendsTree && !!backendNameForPath(path, isBackendsTree)
  const canRescan = !!onResyncBackend && (canResyncBackend?.(path) ?? backendFolder)
  // Where what arrives in this folder also goes.
  const storageMenu = !isBackendsTree && isFolder && path !== '/' ? renderStorageMenu?.(path, onClose) : null
  const automation = isBackendsTree
    ? (backendFolder ? [
        onFileInto && item(<FolderSymlink className={ICON} />, 'File into a tree…', () => onFileInto(path)),
        onStoreOnBackend && item(<HardDrive className={ICON} />, 'Copy to another backend…', () => onStoreOnBackend(path)),
      ] : [])
    : (path !== '/' ? [
        onFileInto && isFolder && item(<FolderSymlink className={ICON} />, 'File into another folder…', () => onFileInto(path)),
        // Without the storage submenus this is the way to a storage placement.
        onStoreOnBackend && isFolder && !storageMenu && item(<FolderSync className={ICON} />, 'Store on a backend…', () => onStoreOnBackend(path)),
        onDownloadRule && item(<Download className={ICON} />, 'Download what links point at…', () => onDownloadRule(path)),
      ] : [])
  if (onFolderRule && (isBackendsTree ? backendFolder : path !== '/')) {
    automation.push(item(<FolderSync className={ICON} />, 'Other automation…', () => onFolderRule(path)))
  }
  const automationRows = automation.filter(Boolean)

  const canRenameFolder = !!onRenameBackendFolder && !!fileBackendTarget(path, isBackendsTree)?.key
  const canRename = path !== '/' && !node.locked && !!onRename && !isBackendsTree
  const transfer = [
    onImportDocuments && item(<FolderTree className={ICON} />, 'Import documents…', () => onImportDocuments(path)),
    onExportDocuments && item(<Download className={ICON} />, 'Export documents…', () => onExportDocuments(path)),
    onImportSubtree && !isBackendsTree && isFolder && item(<FolderTree className={ICON} />, 'Import subtree here…', () => onImportSubtree(path)),
    onExportSubtree && isFolder && item(<Download className={ICON} />, 'Export subtree…', () => onExportSubtree(path)),
  ].filter(Boolean)

  const hasLayerMenu = !isBackendsTree && !!(onLock || onUnlock || onDestroy || canPathBitmapOps || canMergeSubtract || hasLayerSel)
  const canRemove = !isBackendsTree && path !== '/' && !node.locked && !!onRemove
  const canDeleteFromBackend = !!onDeleteBackendFolder && isBackendsTree && !!backendRemovalTarget(path, backends)
  const canRemoveStale = !!onRemove && isBackendsTree && isStaleBackendRoot(path, backends)

  return (
    <ContextMenuShell
      x={x}
      y={y}
      onClose={onClose}
      className="min-w-[12rem] rounded-md border bg-popover p-1 shadow-elevation-3"
    >
        {onShowContent && item(<Eye className={ICON} />, 'Open', () => onShowContent(path, node.id || undefined))}
        {onOpenToSide && item(<Eye className={ICON} />, 'Open to the side', () => onOpenToSide(path))}
        {node.type === 'canvas' && onShareCanvas && item(<Share2 className={ICON} />, 'Share canvas', async () => { await onShareCanvas(path) })}
        {(onShowContent || onOpenToSide) && <MenuSeparator />}

        {(canNewFolder || newEntries.length > 0 || canNewCanvas) && (
          <SubMenu id="new" icon={<Plus className={ICON} />} label="New">
            {canNewFolder && item(<Plus className={ICON} />, 'Folder', () => onStartInlineCreate(path))}
            {canNewFolder && (newEntries.length > 0 || canNewCanvas) && <MenuSeparator />}
            {newEntries.map(({ kind, label, icon: KindIcon }) => (
              <MenuItem
                key={kind} icon={<KindIcon className={ICON} />} label={kind === 'existing' ? 'Existing document…' : `${label}…`}
                onSelect={() => { onAddDocument?.(path, kind); onClose() }}
              />
            ))}
            {canNewCanvas && item(<LayoutDashboard className={cn(ICON, 'text-primary')} />, 'Canvas…', () => onNewCanvas?.(path))}
          </SubMenu>
        )}

        {storageMenu}
        {automationRows.length > 0 && (
          <SubMenu id="automation" icon={<FolderSymlink className={ICON} />} label="Automate">
            {automationRows}
          </SubMenu>
        )}
        {canRescan && item(<RefreshCw className={ICON} />, 'Rescan backend', async () => { await onResyncBackend!(path) })}

        <MenuSeparator />

        {canRenameFolder && item(<Edit2 className={ICON} />, 'Rename', async () => {
          const cur = path.split('/').pop() || ''
          const n = prompt('New folder name:', cur)
          if (!n || n === cur) return
          await onRenameBackendFolder!(path, n)
        })}
        {canRename && item(<Edit2 className={ICON} />, 'Rename', async () => {
          const cur = path.split('/').pop() || ''
          const n = prompt('New name:', cur)
          if (!n || n === cur) return
          await onRename!(path, n)
        })}
        {path !== '/' && onEditFolder && item(<NotebookPen className={ICON} />, 'Edit folder…', () => onEditFolder())}
        {path !== '/' && onChangeIcon && item(<Palette className={ICON} />, 'Change icon', () => onChangeIcon())}
        {/* The folder joins the workspace's Pins tab (M2) as a task-container tile. */}
        {path !== '/' && onTogglePin && item(
          isPinned ? <PinOff className={ICON} /> : <Pin className={ICON} />,
          isPinned ? 'Unpin' : 'Pin',
          async () => { await onTogglePin() },
        )}

        <MenuSeparator />

        {/* Copy out of the backends tree is allowed (cherry-picking documents
            into context/directory trees); Cut and pasting INTO it are not. */}
        {item(<Copy className={ICON} />, 'Copy', () => onCopy(path))}
        {!isBackendsTree && item(<Scissors className={ICON} />, 'Cut', () => onCut(path))}
        {clipboard && !isBackendsTree && item(<Clipboard className={ICON} />, `Paste (${clipboard.mode})`, () => onPaste(path))}
        {pastedDocumentIds && pastedDocumentIds.length > 0 && onPasteDocuments && acceptsDocuments(path, isBackendsTree) && item(
          <Clipboard className={ICON} />,
          imapFolderTarget(path) && isBackendsTree ? `Move ${pastedDocumentIds.length} message(s) here` : `Paste ${pastedDocumentIds.length} document(s)`,
          async () => { await onPasteDocuments(path, pastedDocumentIds) },
        )}
        {transfer.length > 0 && (
          <SubMenu id="transfer" icon={<Download className={ICON} />} label="Import and export">
            {transfer}
          </SubMenu>
        )}

        {hasLayerMenu && (
          <SubMenu id="layer" icon={<Layers className={ICON} />} label="Layer">
            {node.locked
              ? (onUnlock && item(<Unlock className={ICON} />, 'Unlock', async () => { await onUnlock(node.id) }))
              : (onLock && item(<Lock className={ICON} />, 'Lock', async () => { await onLock(node.id) }))}
            {node.locked && node.lockedBy && node.lockedBy.length > 0 && (
              <>
                <MenuLabel>Locked by</MenuLabel>
                {node.lockedBy.map(holder => (
                  <div key={holder} className="flex items-center justify-between gap-2 px-3 py-1 text-xs">
                    <span className="truncate" title={holder}>{holder}</span>
                    {onUnlock && (
                      <button
                        type="button"
                        title={`Remove lock held by ${holder}`}
                        className="shrink-0 text-muted-foreground hover:text-destructive"
                        onClick={() => { void run(async () => { await onUnlock(node.id, holder) }) }}
                      >
                        <Unlock className={ICON} />
                      </button>
                    )}
                  </div>
                ))}
              </>
            )}

            {/* The leaf of THIS path is the source, its ancestors the targets. */}
            {canPathBitmapOps && (
              <>
                <MenuSeparator />
                {onMergeDown && item(<ArrowDownToLine className={ICON} />, 'Merge down (into ancestors)', async () => {
                  if (!confirm(`Merge "${name}" into every layer above it on\n${path}\n\nAfter this, ${path} lists its documents.`)) return
                  await onMergeDown(path)
                })}
                {onSubtractDown && item(<ArrowUpFromLine className={ICON} />, 'Subtract from ancestors', async () => {
                  if (!confirm(`Remove "${name}"'s documents from every layer above it on\n${path}\n\nUndo of "Merge down". Documents an ancestor holds for other reasons are removed from it too.`)) return
                  await onSubtractDown(path)
                })}
              </>
            )}

            {/* Merge / subtract into an explicit ⌃-click selection. */}
            {canMergeSubtract && (
              <>
                <MenuSeparator />
                {onMerge && item(<Layers className={ICON} />, `Merge into ${targetLayers.size} selected`, async () => {
                  if (!confirm(`Merge "${path}" (source) INTO:\n${Array.from(targetLayers.keys()).join('\n')}\n\nThe selected layers gain this layer's documents. This layer is unchanged.`)) return
                  await onMerge(node.id, Array.from(targetLayers.values()))
                })}
                {onSubtract && item(<Layers className={ICON} />, `Subtract from ${targetLayers.size} selected`, async () => {
                  if (!confirm(`Subtract "${path}" (source) FROM:\n${Array.from(targetLayers.keys()).join('\n')}\n\nThe selected layers lose this layer's documents. This layer is unchanged.`)) return
                  await onSubtract(node.id, Array.from(targetLayers.values()))
                })}
              </>
            )}
            {hasLayerSel && !canMergeSubtract && (
              <MenuNote>This is a target. Right-click the source ({sourceLayer?.path}) to merge or subtract.</MenuNote>
            )}

            {path !== '/' && !node.locked && onDestroy && (
              <>
                <MenuSeparator />
                {item(<Trash2 className={ICON} />, 'Destroy layer', async () => {
                  if (confirm(`Permanently destroy layer "${name}" and its bitmap?`)) await onDestroy(node.id)
                }, true)}
              </>
            )}
          </SubMenu>
        )}

        {(canRemove || canDeleteFromBackend || canRemoveStale) && <MenuSeparator />}
        {/* Context removal may preserve children; directory removal includes them. */}
        {canRemove && item(<Trash2 className={ICON} />, 'Remove', async () => {
          if (confirm(`Remove "${path}"${isDirectoryTree ? ' and all children' : ''}?`)) await onRemove!(path, isDirectoryTree)
        }, true)}
        {canRemove && !isDirectoryTree && item(<Trash2 className={ICON} />, 'Remove with everything below', async () => {
          if (confirm(`Remove "${path}" and all children?`)) await onRemove!(path, true)
        }, true)}
        {canDeleteFromBackend && item(<Trash2 className={ICON} />, 'Delete from backend', async () => {
          if (confirm(`Delete folder "${path.split('/').pop()}" and its contents from the backend?`)) await onDeleteBackendFolder!(path)
        }, true)}
        {canRemoveStale && item(<Trash2 className={ICON} />, 'Remove stale backend entry', async () => {
          if (confirm(`Remove "${name}" from the Backends tree? Documents and stored files are kept.`)) await onRemove!(path, true)
        }, true)}
    </ContextMenuShell>
  )
}

// ─── Inline create input ──────────────────────────────────────────────────────

interface InlineCreateProps {
  onConfirm: (name: string) => void
  onCancel: () => void
  placeholder?: string
}

function InlineCreateInput({ onConfirm, onCancel, placeholder = 'folder name…' }: InlineCreateProps) {
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const commit = () => {
    const val = inputRef.current?.value.trim() ?? ''
    if (val) onConfirm(val)
    else onCancel()
  }

  return (
    <div className="flex min-h-11 items-center gap-2 rounded-(--card-radius) px-3 py-2.5 bg-card ring-1 ring-primary/50 shadow-elevation-3 text-sm font-medium">
      <ChevronRight className="w-4 h-4 opacity-0 shrink-0" />
      <input
        ref={inputRef}
        className="flex-1 bg-transparent outline-none min-w-0 text-sm font-medium placeholder:font-normal placeholder:text-muted-foreground"
        placeholder={placeholder}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); commit() }
          if (e.key === 'Escape') onCancel()
        }}
        onBlur={commit}
      />
    </div>
  )
}

// ─── Tree node card ───────────────────────────────────────────────────────────

interface CardNodeProps {
  expansionState?: Map<string, boolean>
  node: TreeNode
  parentPath: string
  depth: number
  isLast: boolean
  selectedPath: string
  pendingPath?: string | null
  contentPath?: string | null
  readOnly: boolean
  sourceLayer: LayerRef | null
  targetLayers: Map<string, string>
  clipboard: Clip | null
  searchQuery: string
  inlineCreateParent: string | null
  onSelect: (path: string) => void
  onAltSelect?: (path: string) => void
  selectedPaths: Set<string>
  onRangeSelect: (path: string, event: React.MouseEvent) => void
  onShowContent?: (path: string) => void
  onCtrl: (path: string, id: string) => void
  onCtxMenu: (e: React.MouseEvent, path: string, node: TreeNode) => void
  onConfirmCreate: (parentPath: string, name: string) => void
  onCancelCreate: () => void
  onOpenPicker?: (e: React.MouseEvent, path: string, node: TreeNode) => void
  styleOverrides: Map<string, LayerStyle>
  // Drag-and-drop
  dragOverPath: string | null
  isCopyDrag: boolean
  onDragStart: (path: string, e: React.DragEvent) => void
  onDragEnter: (path: string, e: React.DragEvent) => void
  onDragOver: (path: string, e: React.DragEvent) => void
  onDragLeave: (path: string, e: React.DragEvent) => void
  onDragEnd: () => void
  onDrop: (path: string, e: React.DragEvent) => void
  backends?: Backend[]
  resyncingPaths?: Set<string>
  policyBadgeFor?: (path: string) => string | null
  removingPaths: Map<string, string>
  // Accordion style: full-width rows, no indent. `trail` is one entry per
  // ancestor (outermost first) — that ancestor's effective colour or null —
  // and draws the depth rail; its last non-null entry is the inherited colour.
  accordion?: boolean
  trail?: ReadonlyArray<string | null>
}

function CardNode({
  expansionState, node, parentPath, depth, isLast, selectedPath, pendingPath, contentPath, readOnly,
  sourceLayer, targetLayers, clipboard, searchQuery,
  inlineCreateParent,
  onSelect, onAltSelect, selectedPaths, onRangeSelect, onShowContent, onCtrl, onCtxMenu,
  onConfirmCreate, onCancelCreate, onOpenPicker, styleOverrides,
  dragOverPath, isCopyDrag, onDragStart, onDragEnter, onDragOver, onDragLeave, onDragEnd, onDrop,
  resyncingPaths, policyBadgeFor, removingPaths, accordion = false, trail = [],
}: CardNodeProps) {
  const longPressMenu = useLongPressContextMenu()

  const path = buildPath(parentPath, node.name)
  const policyBadge = policyBadgeFor?.(path) ?? null
  const style = styleOverrides.get(path) ?? getLayerStyle(node)

  const [expanded, setExpanded] = useState(() =>
    expansionState?.get(node.id || path) ?? (selectedPath !== '/' && (selectedPath === path || selectedPath.startsWith(path + '/')))
  )
  // Follow the selection: navigating from the content view (folder rows,
  // address bar, back/forward) must reveal the selected node, so expand every
  // ancestor whenever the selection moves below this node. Never auto-collapse —
  // a branch the user opened stays open.
  // (State adjusted during render on a prop change — the React-sanctioned
  // form; an effect would paint one collapsed frame first.)
  const [seenSelectedPath, setSeenSelectedPath] = useState(selectedPath)
  if (seenSelectedPath !== selectedPath) {
    setSeenSelectedPath(selectedPath)
    if (selectedPath !== '/' && selectedPath.startsWith(path + '/')) setExpanded(true)
  }

  useEffect(() => { expansionState?.set(node.id || path, expanded) }, [expansionState, node.id, path, expanded])

  if (searchQuery && !nodeMatchesSearch(node, parentPath, searchQuery)) return null

  // Auto-expand when inline create targets this node
  const shouldExpand = expanded || inlineCreateParent === path || (searchQuery.length > 0)

  const hasChildren = node.children && node.children.length > 0
  const isSelected = selectedPath === path || selectedPaths.has(path)
  const isPending = pendingPath === path

  const isSource = sourceLayer?.path === path
  const isTarget = targetLayers.has(path)
  const isCanvas = node.type === 'canvas'

  const handleClick = (e: React.MouseEvent) => {
    if (e.shiftKey) { onRangeSelect(path, e); return }
    if (e.ctrlKey || e.metaKey) { onCtrl(path, node.id); return }
    if (e.altKey && onAltSelect) { onAltSelect(path); return }
    onSelect(path)
  }

  const handleDoubleClick = (e: React.MouseEvent) => {
    if (!hasChildren || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
    // Row controls already handle their own clicks; a double-click on an
    // expander, icon picker or menu must not also toggle the row.
    if ((e.target as Element).closest('button, input, textarea, select, a, [contenteditable="true"]')) return
    e.preventDefault()
    e.stopPropagation()
    setExpanded(value => !value)
  }

  // ── Accordion style ───────────────────────────────────────────────────────
  // Colour is an indicator, not a fill: most layers are uncoloured, so the row
  // itself stays neutral (a tint that steps with depth) and colour lives in the
  // swatch around the icon plus the depth rail. The selected row is the only
  // solid one; the open route to it is tinted a step stronger than its siblings.
  const inheritedColor = [...trail].reverse().find(Boolean) ?? null
  const effectiveColor = style.color || inheritedColor
  const childTrail = accordion ? [...trail, effectiveColor] : trail
  const onSelectedRoute = selectedPath !== '/' && selectedPath.startsWith(path + '/')
  const plain = !isSource && !isTarget
  const solidSelected = plain && isSelected
  const mix = (color: string, pct: number) => `color-mix(in oklab, ${color} ${pct}%, var(--card))`
  // Overlays are relative to whatever the row ended up as, so they hold at any
  // depth and in both schemes (a fixed mix with --card vanished in dark mode).
  const veil = (pct: number) => `color-mix(in oklab, currentColor ${pct}%, transparent)`
  // Theme surfaces carry hierarchy; folder colours stay in the icon and rail.
  const level = Math.min(depth, 5)
  const isOpenParent = shouldExpand && !!hasChildren
  const headerSolid = plain && !solidSelected && !node.locked && isOpenParent
  const shade = Math.min(3 + level * 2 + (onSelectedRoute ? 4 : 0) + (isPending ? 3 : 0), 18)
  // Keep sticky headers opaque while using the theme's paired accent colours.
  const accordionBg = solidSelected ? 'var(--primary)'
    : isSource ? mix('var(--info)', 12)
    : isTarget ? mix('var(--warning)', 12)
    : headerSolid ? 'var(--accent)'
    : mix('var(--muted-foreground)', shade)
  const accordionText = solidSelected ? 'text-primary-foreground'
    : headerSolid ? 'text-accent-foreground' : 'text-foreground'
  const sticks = accordion && shouldExpand && hasChildren && depth < ACCORDION_STICKY_DEPTH

  const accordionRow = (
    <div
      data-tree-path={path}
      data-selected={selectedPaths.has(path) || undefined}
      data-active={isSelected || undefined}
      className={cn(
        'group relative flex cursor-pointer select-none items-stretch overflow-hidden text-sm',
        'after:pointer-events-none after:absolute after:inset-0 after:bg-foreground/0 after:transition-colors hover:after:bg-foreground/[0.07]',
        accordionText,
        isSource && 'ring-1 ring-inset ring-info/40',
        isTarget && !isSource && 'ring-1 ring-inset ring-warning/40',
        dragOverPath === path && !readOnly && !isCopyDrag && 'ring-2 ring-inset ring-info',
        dragOverPath === path && !readOnly && isCopyDrag && 'ring-2 ring-inset ring-success',
      )}
      style={{
        height: ACCORDION_ROW_H,
        background: accordionBg,
        borderBottom: '1px solid var(--border)',
        ...(sticks ? { position: 'sticky' as const, top: depth * ACCORDION_ROW_H, zIndex: 20 - depth } : {}),
      }}
      draggable={!readOnly && !node.metadata?.backendTrash}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      {...(!readOnly ? longPressMenu : {})}
      onContextMenu={e => { if (!readOnly) { e.preventDefault(); onCtxMenu(e, path, node) } }}
      onDragStart={e => { if (!readOnly) onDragStart(path, e) }}
      onDragEnter={e => { if (!readOnly) onDragEnter(path, e) }}
      onDragOver={e => { if (!readOnly) onDragOver(path, e) }}
      onDragLeave={e => onDragLeave(path, e)}
      onDragEnd={() => onDragEnd()}
      onDrop={e => { if (!readOnly) onDrop(path, e) }}
    >
      {/* Depth rail: one stripe per ancestor, in that ancestor's colour. */}
      {trail.length > 0 && (
        <span className="flex shrink-0 gap-px" aria-hidden>
          {trail.map((color, i) => (
            <span key={i} className="w-[3px]" style={{ background: color ? `color-mix(in oklab, ${color} 35%, var(--border))` : 'var(--border)' }} />
          ))}
        </span>
      )}

      {/* Colour swatch + icon. Own colour is solid, an inherited one is a wash. */}
      {(() => {
        const swatchStyle = style.color
          ? { background: style.color }
          : inheritedColor
            ? { background: `color-mix(in oklab, ${inheritedColor} 45%, transparent)` }
            : { background: veil(10) }
        const iconEl = (
          <Icon
            icon={style.icon || (isCanvas ? DEFAULT_CANVAS_ICON : DEFAULT_FOLDER_ICON)}
            width={18}
            height={18}
            className={cn(
              'shrink-0',
              style.color ? onAccentTextClass(style.color)
                : solidSelected ? 'text-primary-foreground' : headerSolid ? 'text-current' : 'text-foreground/80',
            )}
          />
        )
        const cls = 'flex w-10 shrink-0 items-center justify-center'
        return onOpenPicker ? (
          <button
            type="button"
            className={cls}
            style={swatchStyle}
            title="Change icon"
            onClick={e => {
              if (isCoarsePointer()) return // bubbles to the row → select
              e.stopPropagation(); onOpenPicker(e, path, node)
            }}
            onContextMenu={e => { e.preventDefault(); e.stopPropagation(); onOpenPicker(e, path, node) }}
          >
            {iconEl}
          </button>
        ) : <span className={cls} style={swatchStyle}>{iconEl}</span>
      })()}

      <span
        className={cn('min-w-0 flex-1 self-center truncate px-2.5', isSelected || onSelectedRoute || isOpenParent ? 'font-semibold' : 'font-medium')}
        title={node.description || undefined}
      >
        {node.label || node.name}
      </span>

      {removingPaths.has(path) && (
        <RefreshCw className="mr-1 h-3.5 w-3.5 shrink-0 animate-spin self-center" aria-label={removingPaths.get(path)} />
      )}
      {resyncingPaths?.has(path) && (
        <RefreshCw className="mr-1 h-3.5 w-3.5 shrink-0 animate-spin self-center opacity-70" aria-label="Indexing" />
      )}
      {policyBadge && (
        <FolderSync className="mr-1 h-3 w-3 shrink-0 self-center text-muted-foreground" aria-label={policyBadge}>
          <title>{policyBadge}</title>
        </FolderSync>
      )}

      {!readOnly && (
        <button
          type="button"
          className="reveal-on-hover shrink-0 self-center rounded p-1 hover:bg-foreground/10"
          onClick={e => { e.stopPropagation(); onCtxMenu(e, path, node) }}
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      )}

      {/* Expand handle on the right: a full touch target with its own surface,
          so it reads as a control apart from the row body (which navigates). */}
      <button
        type="button"
        className={cn(
          'relative z-[1] flex w-12 shrink-0 cursor-pointer items-center justify-center transition-colors',
          'bg-[color-mix(in_oklab,currentColor_9%,transparent)] hover:bg-[color-mix(in_oklab,currentColor_24%,transparent)] active:bg-[color-mix(in_oklab,currentColor_32%,transparent)]',
          !hasChildren && inlineCreateParent !== path && 'invisible',
        )}
        style={{ borderLeft: `1px solid ${veil(16)}` }}
        aria-label={shouldExpand ? 'Collapse' : 'Expand'}
        aria-expanded={shouldExpand}
        title={shouldExpand ? 'Collapse' : 'Expand'}
        onClick={e => { e.stopPropagation(); setExpanded(v => !v) }}
      >
        {shouldExpand ? <ChevronDown className="h-5 w-5" strokeWidth={2.25} /> : <ChevronRight className="h-5 w-5" strokeWidth={2.25} />}
      </button>
    </div>
  )

  return (
    <div className="relative">
      {accordion ? accordionRow : (<>
      <div
        className="pointer-events-none absolute top-0 w-px bg-border"
        style={{
          left: `-${TREE_BRANCH_GUTTER / 2}px`,
          ...(isLast ? { height: '1.375rem' } : { bottom: 0 }),
        }}
      />
      <div
        className="pointer-events-none absolute top-[1.375rem] h-px bg-border"
        style={{
          left: `-${TREE_BRANCH_GUTTER / 2}px`,
          width: `${TREE_BRANCH_GUTTER / 2}px`,
        }}
      />

      <div
        data-tree-path={path}
      data-selected={selectedPaths.has(path) || undefined}
      data-active={isSelected || undefined}
        className={cn(
          'group relative flex min-h-11 items-center gap-2 rounded-(--card-radius) px-3 py-2.5 cursor-pointer transition-all select-none overflow-hidden',
          'shadow-elevation-3 hover:shadow-elevation-4 text-sm',
          'before:absolute before:left-0 before:top-0 before:bottom-0 before:w-1.5 before:transition-colors',
          isSource && 'ring-1 ring-info/40 bg-info/10 before:bg-info',
          isTarget && !isSource && 'ring-1 ring-warning/40 bg-warning/10 before:bg-warning',
          !isSource && !isTarget && isSelected && !node.locked && 'bg-primary/[0.08] hover:bg-primary/[0.12] before:bg-primary',
          !isSource && !isTarget && isSelected && node.locked && 'bg-warning/15 hover:bg-warning/20 before:bg-primary',
          !isSource && !isTarget && !isSelected && isPending && 'bg-primary/[0.03] before:bg-transparent',
          !isSource && !isTarget && !isSelected && !isPending && !node.locked && 'bg-card hover:bg-primary/[0.04] before:bg-transparent',
          !isSource && !isTarget && !isSelected && node.locked && 'bg-warning/15 hover:bg-warning/20 before:bg-warning',
          dragOverPath === path && !readOnly && !isCopyDrag && 'ring-2 ring-info bg-info-subtle/50',
          dragOverPath === path && !readOnly && isCopyDrag && 'ring-2 ring-success bg-success-subtle/50',
        )}
        style={{ borderRight: style.color ? `4px solid ${style.color}` : '4px solid transparent' }}
        draggable={!readOnly && !node.metadata?.backendTrash}
        onClick={handleClick}
        onDoubleClick={handleDoubleClick}
        {...(!readOnly ? longPressMenu : {})}
      onContextMenu={e => { if (!readOnly) { e.preventDefault(); onCtxMenu(e, path, node) } }}
        onDragStart={e => { if (!readOnly) onDragStart(path, e) }}
        onDragEnter={e => { if (!readOnly) onDragEnter(path, e) }}
        onDragOver={e => { if (!readOnly) onDragOver(path, e) }}
        onDragLeave={e => onDragLeave(path, e)}
        onDragEnd={() => onDragEnd()}
        onDrop={e => { if (!readOnly) onDrop(path, e) }}
      >
        <button
          type="button"
          className={cn('shrink-0 text-muted-foreground hover:text-foreground', !hasChildren && inlineCreateParent !== path && 'invisible')}
          aria-label={shouldExpand ? 'Collapse' : 'Expand'}
          aria-expanded={shouldExpand}
          onClick={e => { e.stopPropagation(); setExpanded(v => !v) }}
        >
          {shouldExpand ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </button>

        {(() => {
          const iconEl = (
            <Icon
              icon={style.icon || (isCanvas ? DEFAULT_CANVAS_ICON : DEFAULT_FOLDER_ICON)}
              width={16}
              height={16}
              color={style.color || undefined}
              className={cn('shrink-0', !style.color && (isCanvas ? 'text-primary' : 'text-muted-foreground'))}
            />
          )
          return onOpenPicker ? (
            <button
              type="button"
              className="shrink-0 rounded p-0.5 -m-0.5 hover:bg-muted-foreground/10 touch-target"
              title="Change icon"
              // Touch: a plain tap on the icon must act like a row tap (a
              // finger aiming at the row easily lands on it) — the picker
              // opens via long-press (contextmenu) instead.
              onClick={e => {
                if (isCoarsePointer()) return // bubbles to the row → select
                e.stopPropagation(); onOpenPicker(e, path, node)
              }}
              onContextMenu={e => { e.preventDefault(); e.stopPropagation(); onOpenPicker(e, path, node) }}
            >
              {iconEl}
            </button>
          ) : iconEl
        })()}

        <span
          className="flex-1 truncate font-medium"
          title={node.description || undefined}
        >
          {node.label || node.name}
        </span>

        {removingPaths.has(path) && (
          <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" aria-label={removingPaths.get(path)} />
        )}
        {resyncingPaths?.has(path) && (
          <RefreshCw
            className="w-3.5 h-3.5 shrink-0 animate-spin text-muted-foreground"
            aria-label="Indexing"
          />
        )}
        {policyBadge && (
          <FolderSync className="w-3 h-3 shrink-0 text-muted-foreground" aria-label={policyBadge}>
            <title>{policyBadge}</title>
          </FolderSync>
        )}

        {!readOnly && (
          <button
            type="button"
            className="shrink-0 reveal-on-hover p-1 rounded hover:bg-muted-foreground/10 text-muted-foreground"
            onClick={e => { e.stopPropagation(); onCtxMenu(e, path, node) }}
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        )}
      </div>
      </>)}

      {shouldExpand && (hasChildren || inlineCreateParent === path) && (
        <div className={accordion ? undefined : 'ml-[22px] mt-2 mb-1 space-y-1.5'}>
          {inlineCreateParent === path && (
            <InlineCreateInput
              onConfirm={name => onConfirmCreate(path, name)}
              onCancel={onCancelCreate}
            />
          )}
          {node.children?.map((child, index) => (
            <CardNode
              key={child.id || child.name}
              node={child}
              expansionState={expansionState}
              parentPath={path}
              depth={depth + 1}
              isLast={index === (node.children?.length ?? 0) - 1}
              selectedPath={selectedPath}
              pendingPath={pendingPath}
              contentPath={contentPath}
              readOnly={readOnly}
              sourceLayer={sourceLayer}
              targetLayers={targetLayers}
              clipboard={clipboard}
              searchQuery={searchQuery}
              inlineCreateParent={inlineCreateParent}
              onSelect={onSelect}
              onAltSelect={onAltSelect}
              selectedPaths={selectedPaths}
              onRangeSelect={onRangeSelect}
              onShowContent={onShowContent}
              onCtrl={onCtrl}
              onCtxMenu={onCtxMenu}
              onConfirmCreate={onConfirmCreate}
              onCancelCreate={onCancelCreate}
              onOpenPicker={onOpenPicker}
              styleOverrides={styleOverrides}
              dragOverPath={dragOverPath}
              isCopyDrag={isCopyDrag}
              onDragStart={onDragStart}
              onDragEnter={onDragEnter}
              onDragOver={onDragOver}
              onDragLeave={onDragLeave}
              onDragEnd={onDragEnd}
              onDrop={onDrop}
              resyncingPaths={resyncingPaths}
              policyBadgeFor={policyBadgeFor}
              removingPaths={removingPaths}
              accordion={accordion}
              trail={childTrail}
            />
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Root ─────────────────────────────────────────────────────────────────────

export function MenuTreeView({
  root, expansionState, workspaceId, treeName = 'context', isBackendsTree = false, onRestoreTrash, onDiscardTrash, selectedPath, pendingPath, onSelect, isLoading = false, readOnly = false,
  onFileInto, onStoreOnBackend, onFolderRule, onDownloadRule, renderStorageMenu, policyBadgeFor,
  rootLabel, contentPath, onShowContent, onOpenToSide, onAltSelect,
  onInsertPath, onNewCanvas, onAddDocument, onShareCanvas, onRemovePath, onRenamePath, onMovePath, onCopyPath,
  onExportSubtree, onImportSubtree, onImportDocuments, onExportDocuments,
  pastedDocumentIds, onPasteDocuments,
  onLockLayer, onUnlockLayer, onDestroyLayer, onMergeLayer, onSubtractLayer,
  onMergeDown, onSubtractDown,
  onResyncBackend, canResyncBackend,
  onCreateBackendFolder, onRenameBackendFolder, onDeleteBackendFolder,
  onUpdateNode,
  isPathPinned,
  onTogglePin,
  onEditFolder,
  searchQuery = '',
  resyncingPaths, backends,
}: MenuTreeViewProps) {
  const accordion = useTreeAccordion()
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set())
  const selectionAnchor = useRef<string | null>(null)
  const handleSelect = (path: string) => {
    selectionAnchor.current = path
    setSelectedPaths(new Set())
    onSelect(path)
  }
  const handleRangeSelect = (path: string, event: React.MouseEvent) => {
    event.preventDefault()
    const rows = event.currentTarget.closest('[data-menu-tree]')?.querySelectorAll<HTMLElement>('[data-tree-path]')
    const paths = Array.from(rows || [], row => row.dataset.treePath!)
    const anchor = selectionAnchor.current || selectedPath
    setSelectedPaths(selectTreeRange(paths, anchor, path))
    selectionAnchor.current = paths.includes(anchor) ? anchor : path
  }

  const [clipboard, setClipboard] = useState<Clip | null>(null)
  const [sourceLayer, setSourceLayer] = useState<LayerRef | null>(null)
  const [targetLayers, setTargetLayers] = useState<Map<string, string>>(new Map())
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; path: string; node: TreeNode } | null>(null)
  const [removingPaths, setRemovingPaths] = useState<Map<string, string>>(new Map())
  const removingRef = useRef(new Set<string>())
  const handleRemovePath = useCallback(async (path: string, recursive = false, purge = false, destroy = false) => {
    const physical = isBackendsTree && !isStaleBackendRoot(path, backends)
    if (!(physical ? onDeleteBackendFolder : onRemovePath) || [...removingRef.current].some(p => p === path || p.startsWith(path + '/') || path.startsWith(p + '/'))) return false
    removingRef.current.add(path)
    const message = physical ? 'Deleting from backend…' : destroy ? 'Removing documents and backend files…' : purge ? 'Removing and purging documents…' : 'Removing folder…'
    setRemovingPaths(previous => new Map(previous).set(path, message))
    try {
      return physical ? await onDeleteBackendFolder!(path) : await onRemovePath!(path, isBackendsTree || treeName === 'directory' || recursive, purge, destroy)
    } finally {
      removingRef.current.delete(path)
      setRemovingPaths(previous => {
        const next = new Map(previous)
        next.delete(path)
        return next
      })
    }
  }, [onRemovePath, onDeleteBackendFolder, isBackendsTree, treeName, backends])
  const [picker, setPicker] = useState<{ x: number; y: number; path: string; node: TreeNode } | null>(null)
  // Live style preview keyed by path; persistence is debounced. Cleared on
  // every tree refetch (root identity change) so server data takes over.
  const [styleOverrides, setStyleOverrides] = useState<Map<string, LayerStyle>>(new Map())
  const [prevRoot, setPrevRoot] = useState(root)
  const persistTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  // Latest merged style for the open picker session. Survives the
  // styleOverrides reset below — the debounced persist triggers a refetch
  // mid-session, and without this the next pick would merge onto the stale
  // pre-edit style from picker.node, dropping the change just saved.
  const pickerStyleRef = useRef<{ path: string; style: LayerStyle } | null>(null)
  // State mirror of pickerStyleRef — same value, written in the same handlers
  // (batched with their existing setState calls) so the render-time reset
  // below can read it without touching the ref during render.
  const [keptPickerStyle, setKeptPickerStyle] = useState<{ path: string; style: LayerStyle } | null>(null)

  // Drop optimistic style overrides once fresh server data arrives (root
  // identity changes on refetch). Reset-on-prop-change happens during render.
  // Keep the open picker session's style so its preview doesn't flicker back.
  if (root !== prevRoot) {
    setPrevRoot(root)
    const kept = keptPickerStyle
    setStyleOverrides(kept ? new Map([[kept.path, kept.style]]) : new Map())
  }
  const [inlineCreateParent, setInlineCreateParent] = useState<string | null>(null)

  // ── Drag-and-drop state ───────────────────────────────────────────────────
  const [dragOverPath, setDragOverPath] = useState<string | null>(null)
  const [isCopyDrag, setIsCopyDrag] = useState(false)
  const [copyModeSticky, setCopyModeSticky] = useState(false)
  // Context moves merge the moved layer into its new ancestors by default
  // so the destination path continues to show its documents.
  const [mergeDownOnMove, setMergeDownOnMove] = useState(true)
  const mergeDownOnMoveRef = useRef(true)
  const draggedPathRef = useRef<string | null>(null)
  const draggedTreeRef = useRef<string>(treeName)
  const isCopyRef = useRef(false)
  const copyModeStickyRef = useRef(false)

  useEffect(() => {
    const onClipboard = (event: Event) => {
      setClipboard((event as CustomEvent<Clip | null>).detail ?? null)
    }
    window.addEventListener('tree:path-clipboard', onClipboard)
    return () => window.removeEventListener('tree:path-clipboard', onClipboard)
  }, [])

  // Track ctrl/meta/alt globally — Firefox fires keydown/keyup during drag
  // (Chrome does not). Respect sticky toggle as the floor.
  useEffect(() => {
    const sync = (e: KeyboardEvent) => {
      const next = e.ctrlKey || e.altKey || copyModeStickyRef.current
      isCopyRef.current = next
      setIsCopyDrag(next)
    }
    window.addEventListener('keydown', sync)
    window.addEventListener('keyup', sync)
    return () => {
      window.removeEventListener('keydown', sync)
      window.removeEventListener('keyup', sync)
    }
  }, [])

  const isValidPathDrop = useCallback((src: string, tgt: string, isCopy: boolean): boolean => {
    if (backendTrashLocation(draggedTreeRef.current, src) || backendTrashLocation(treeName, tgt)) return false
    if (draggedTreeRef.current !== treeName) return true
    const ns = src.endsWith('/') ? src.slice(0, -1) : src
    const nt = tgt.endsWith('/') ? tgt.slice(0, -1) : tgt
    const srcParent = ns.substring(0, ns.lastIndexOf('/')) || '/'
    if (nt.startsWith(ns + '/')) return false
    if (ns === nt) return false
    if (!isCopy && nt === srcParent) return false
    return true
  }, [treeName])

  const handleDragStart = useCallback((path: string, e: React.DragEvent) => {
    if (backendTrashLocation(treeName, path)) { e.preventDefault(); return }
    draggedPathRef.current = path
    draggedTreeRef.current = treeName
    e.dataTransfer.setData('text/plain', path)
    e.dataTransfer.setData('application/x-canvas-tree-path', JSON.stringify({ path, treeName }))
    e.dataTransfer.effectAllowed = 'copyMove'
  }, [treeName])

  const eventIsCopy = (e: React.DragEvent) =>
    e.ctrlKey || e.altKey || copyModeStickyRef.current

  const handleDragEnter = useCallback((path: string, e: React.DragEvent) => {
    if (backendTrashLocation(treeName, path)) return
    const src = draggedPathRef.current
    const isCopy = eventIsCopy(e)
    if (isCopy !== isCopyRef.current) { isCopyRef.current = isCopy; setIsCopyDrag(isCopy) }
    if (src) {
      if (!isValidPathDrop(src, path, isCopy)) return
    } else if (isFileDrag(e.dataTransfer)) {
      if (!workspaceId || !acceptsFiles(path, isBackendsTree)) return
    } else if (isDocumentDrag(e) && !acceptsDocuments(path, isBackendsTree)) return
    e.preventDefault()
    setDragOverPath(path)
  }, [isValidPathDrop, treeName, isBackendsTree, workspaceId])

  const handleDragOver = useCallback((path: string, e: React.DragEvent) => {
    if (backendTrashLocation(treeName, path)) { e.dataTransfer.dropEffect = 'none'; return }
    const isCopy = eventIsCopy(e)
    if (isCopy !== isCopyRef.current) {
      isCopyRef.current = isCopy
      setIsCopyDrag(isCopy)
    }
    const src = draggedPathRef.current
    if (src) {
      if (!isValidPathDrop(src, path, isCopy)) {
        e.dataTransfer.dropEffect = 'none'
        return
      }
    } else if (isFileDrag(e.dataTransfer)) {
      if (!workspaceId || !acceptsFiles(path, isBackendsTree)) { e.dataTransfer.dropEffect = 'none'; return }
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      return
    } else if (isDocumentDrag(e)) {
      if (!acceptsDocuments(path, isBackendsTree)) { e.dataTransfer.dropEffect = 'none'; return }
      // Documents: a plain drop copies (links), Shift moves; mail only moves.
      e.preventDefault()
      e.dataTransfer.dropEffect = e.shiftKey || (isBackendsTree && imapFolderTarget(path)) ? 'move' : 'copy'
      return
    }
    e.preventDefault()
    e.dataTransfer.dropEffect = isCopy && !isBackendsTree ? 'copy' : 'move'
  }, [isValidPathDrop, treeName, isBackendsTree, workspaceId])

  const handleDragLeave = useCallback((path: string, e: React.DragEvent) => {
    if (!(e.currentTarget as Node).contains(e.relatedTarget as Node)) {
      setDragOverPath(prev => prev === path ? null : prev)
    }
  }, [])

  const handleDragEnd = useCallback(() => {
    draggedPathRef.current = null
    draggedTreeRef.current = treeName
    isCopyRef.current = false
    setIsCopyDrag(false)
    setDragOverPath(null)
  }, [treeName])

  const handleDrop = useCallback(async (targetPath: string, e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (backendTrashLocation(treeName, targetPath)) return
    if (isFileDrag(e.dataTransfer)) {
      setDragOverPath(null)
      if (!workspaceId || !acceptsFiles(targetPath, isBackendsTree)) return
      try {
        await uploadDroppedFiles(e.dataTransfer, { mode: 'workspace', workspaceName: workspaceId, path: targetPath, treeName, treeType: treeTypeForName(treeName) })
      } catch (err) { alert(err instanceof Error ? err.message : String(err)) }
      return
    }
    // Documents dragged from the content area carry an application/json
    // payload ({ type: 'document', documentIds }) — link them into the
    // drop path instead of treating the drop as a tree-path move.
    const docPayload = (() => {
      try { return JSON.parse(e.dataTransfer.getData('application/json')) as DocumentDragPayload }
      catch { return null }
    })()
    if (docPayload?.type === 'document' && Array.isArray(docPayload.documentIds) && docPayload.documentIds.length) {
      draggedPathRef.current = null
      isCopyRef.current = false
      setIsCopyDrag(false)
      setDragOverPath(null)
      if (isSameDocumentFolder(docPayload, workspaceId, treeName, targetPath)) return
      if (onPasteDocuments && acceptsDocuments(targetPath, isBackendsTree)) {
        try { await onPasteDocuments(targetPath, docPayload.documentIds, { move: e.shiftKey, sourcePath: docPayload.sourcePath, sourceTreeName: docPayload.sourceTreeName }) }
        catch (err) { alert(err instanceof Error ? err.message : String(err)) }
      }
      return
    }
    const payload = (() => {
      try { return JSON.parse(e.dataTransfer.getData('application/x-canvas-tree-path')) as { path?: string; treeName?: string } }
      catch { return null }
    })()
    const src = payload?.path || e.dataTransfer.getData('text/plain')
    const sourceTreeName = payload?.treeName || draggedTreeRef.current || treeName
    if (backendTrashLocation(sourceTreeName, src)) return
    const isCopy = eventIsCopy(e) || isCopyRef.current
    draggedPathRef.current = null
    draggedTreeRef.current = treeName
    isCopyRef.current = false
    setIsCopyDrag(false)
    setDragOverPath(null)
    if (!src) return
    const isRecursive = e.shiftKey
    const isCrossTree = sourceTreeName !== treeName
    if (!isCrossTree && src === targetPath) return
    if (!isCrossTree && !isValidPathDrop(src, targetPath, isCopy)) return
    try {
      if (isCopy && onCopyPath) {
        await onCopyPath(src, targetPath, isRecursive, sourceTreeName, treeName)
      } else if (!isCopy && onMovePath) {
        const mergeDown = mergeDownOnMoveRef.current && !isBackendsTree && Boolean(onMergeDown)
        await onMovePath(src, targetPath, isRecursive, sourceTreeName, treeName, mergeDown ? { mergeDown } : undefined)
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err))
    }
  }, [isValidPathDrop, onCopyPath, onMovePath, onPasteDocuments, workspaceId, treeName, isBackendsTree, onMergeDown])

  const q = searchQuery.trim()

  const openCtxMenu = useCallback((e: React.MouseEvent, path: string, node: TreeNode) => {
    e.stopPropagation()
    setCtxMenu({ x: e.clientX, y: e.clientY, path, node })
  }, [])

  const openPicker = useCallback((e: React.MouseEvent, path: string, node: TreeNode) => {
    e.stopPropagation()
    if (node.metadata?.backendTrash) return
    pickerStyleRef.current = null
    setKeptPickerStyle(null)
    setPicker({ x: e.clientX, y: e.clientY, path, node })
  }, [])

  const handleStyleChange = useCallback((change: LayerStyle) => {
    if (!picker || !onUpdateNode) return
    const path = picker.path
    const base: LayerStyle = styleOverrides.get(path)
      ?? (pickerStyleRef.current?.path === path ? pickerStyleRef.current.style : getLayerStyle(picker.node))
    const next: LayerStyle = { ...base, ...change }
    pickerStyleRef.current = { path, style: next }
    setKeptPickerStyle({ path, style: next })
    // Instant local preview for both the tree row and the picker.
    setStyleOverrides(prev => new Map(prev).set(path, next))
    // Debounced persist — the native color input fires rapidly while dragging.
    const metadata = mergeLayerStyle(picker.node.metadata, next)
    const timers = persistTimers.current
    const pending = timers.get(path)
    if (pending) clearTimeout(pending)
    timers.set(path, setTimeout(() => {
      timers.delete(path)
      onUpdateNode(path, { metadata }).catch(err => alert(err instanceof Error ? err.message : String(err)))
    }, 350))
  }, [picker, onUpdateNode, styleOverrides])

  const handleCtrl = useCallback((path: string, id: string) => {
    if (!sourceLayer) {
      setSourceLayer({ path, id })
      setTargetLayers(new Map())
    } else if (path === sourceLayer.path) {
      setSourceLayer(null)
      setTargetLayers(new Map())
    } else {
      setTargetLayers(prev => {
        const next = new Map(prev)
        if (next.has(path)) next.delete(path)
        else next.set(path, id)
        return next
      })
    }
  }, [sourceLayer])

  const handlePaste = useCallback(async (target: string) => {
    if (!clipboard || !onMovePath || !onCopyPath) return
    // target is the parent to paste under; prevent pasting into self or own descendants
    if (clipboard.treeName === treeName && (target === clipboard.path || target.startsWith(clipboard.path + '/'))) return
    if (clipboard.mode === 'cut') {
      const mergeDown = mergeDownOnMoveRef.current && !isBackendsTree && Boolean(onMergeDown)
      await onMovePath(clipboard.path, target, false, clipboard.treeName, treeName, mergeDown ? { mergeDown } : undefined)
      setClipboard(null)
      window.dispatchEvent(new CustomEvent('tree:path-clipboard', { detail: null }))
    } else {
      // Pasting a folder means the whole folder: recursive so subfolders and
      // their document links are mirrored (cross-tree copies included).
      await onCopyPath(clipboard.path, target, true, clipboard.treeName, treeName)
    }
  }, [clipboard, onMovePath, onCopyPath, treeName, isBackendsTree, onMergeDown])

  useEffect(() => {
    if (readOnly) return
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return
      if (event.key !== 'F6') return
      event.preventDefault()
      if (clipboard?.mode === 'cut') {
        handlePaste(selectedPath)
        return
      }
      const next = { mode: 'cut' as const, path: selectedPath, treeName }
      setClipboard(next)
      window.dispatchEvent(new CustomEvent('tree:path-clipboard', { detail: next }))
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [clipboard, handlePaste, readOnly, selectedPath, treeName])

  const handleConfirmCreate = useCallback(async (parentPath: string, name: string) => {
    setInlineCreateParent(null)
    const full = parentPath === '/' ? `/${name}` : `${parentPath}/${name}`
    try {
      if (fileBackendTarget(parentPath, isBackendsTree) && onCreateBackendFolder) {
        // Under a writable file backend: create a real fs directory, not a tree layer.
        if (await onCreateBackendFolder(parentPath, name)) onSelect(full)
      } else {
        if (onInsertPath && await onInsertPath(full, true)) onSelect(full)
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err))
    }
  }, [onInsertPath, onCreateBackendFolder, onSelect, isBackendsTree])

  const handleCancelCreate = useCallback(() => {
    setInlineCreateParent(null)
  }, [])

  const copyPath = useCallback((path: string, mode: 'copy' | 'cut') => {
    const next = { mode, path, treeName }
    setClipboard(next)
    window.dispatchEvent(new CustomEvent('tree:path-clipboard', { detail: next }))
  }, [treeName])

  // Keyboard on the selected folder, scoped to the tree container (not
  // window) so it never fires while the user is in the document list:
  // Ctrl/⌘+V pastes copied DOCUMENTS into it (else a copied folder),
  // Ctrl/⌘+C / X copy or cut the folder itself, Delete/Backspace removes it.
  const handleTreeKeyDown = useCallback((event: React.KeyboardEvent) => {
    if (readOnly || isTextInteraction(event.target) || (selectedPath && backendTrashLocation(treeName, selectedPath))) return
    if (matchesShortcut(event, 'Mod+V')) {
      if (pastedDocumentIds?.length && onPasteDocuments && selectedPath && acceptsDocuments(selectedPath, isBackendsTree)) {
        event.preventDefault()
        void onPasteDocuments(selectedPath, pastedDocumentIds).catch(() => {})
      } else if (clipboard && selectedPath) {
        event.preventDefault()
        void handlePaste(selectedPath).catch(err => alert(err instanceof Error ? err.message : String(err)))
      }
      return
    }
    if (selectedPath && selectedPath !== '/' && (matchesShortcut(event, 'Mod+C') || (!isBackendsTree && matchesShortcut(event, 'Mod+X')))) {
      event.preventDefault()
      copyPath(selectedPath, event.key.toLowerCase() === 'x' ? 'cut' : 'copy')
      return
    }
    const stale = isBackendsTree && isStaleBackendRoot(selectedPath || '', backends)
    if (isBackendsTree && !stale ? !onDeleteBackendFolder || !backendRemovalTarget(selectedPath || '', backends) : !onRemovePath) return
    if (event.key !== 'Delete' && event.key !== 'Backspace') return
    if (!selectedPath || selectedPath === '/') return
    event.preventDefault()
    const node = findTreeNodeByPath(root, selectedPath)
    if (!isBackendsTree && node?.locked) { alert(`"${selectedPath}" is locked`); return }
    if (confirm(stale ? `Remove "${selectedPath}" from the Backends tree? Documents and stored files are kept.` : isBackendsTree ? `Delete "${selectedPath}" and its contents from this backend?` : `Remove "${selectedPath}"${treeName === 'directory' ? ' and all children' : ''}?`)) {
      handleRemovePath(selectedPath, false).catch(err => alert(err instanceof Error ? err.message : String(err)))
    }
  }, [readOnly, onRemovePath, onDeleteBackendFolder, handleRemovePath, selectedPath, root, pastedDocumentIds, onPasteDocuments, clipboard, handlePaste, isBackendsTree, copyPath, treeName, backends])

  const toggleCopyMode = useCallback(() => {
    setCopyModeSticky(v => {
      const next = !v
      copyModeStickyRef.current = next
      isCopyRef.current = next
      setIsCopyDrag(next)
      return next
    })
  }, [])

  if (isLoading) return <div className="px-3 py-3 text-xs text-muted-foreground">Loading tree…</div>
  if (!root) return <div className="px-3 py-3 text-xs text-muted-foreground">No tree available</div>

  const hasSelection = sourceLayer || targetLayers.size > 0

  // Shared props for CardNode
  const cardProps = {
    expansionState,
    accordion,
    selectedPath, pendingPath, contentPath, readOnly,
    sourceLayer, targetLayers, clipboard, searchQuery: q,
    inlineCreateParent,
    onSelect: handleSelect, onAltSelect, selectedPaths, onRangeSelect: handleRangeSelect, onShowContent, onCtrl: handleCtrl, onCtxMenu: openCtxMenu,
    onConfirmCreate: handleConfirmCreate, onCancelCreate: handleCancelCreate,
    onOpenPicker: onUpdateNode ? openPicker : undefined,
    styleOverrides,
    dragOverPath,
    isCopyDrag,
    onDragStart: handleDragStart,
    onDragEnter: handleDragEnter,
    onDragOver: handleDragOver,
    onDragLeave: handleDragLeave,
    onDragEnd: handleDragEnd,
    onDrop: handleDrop,
    resyncingPaths, backends,
    policyBadgeFor: isBackendsTree ? undefined : policyBadgeFor,
    removingPaths,
  }

  return (
    // Mobile: long names in deep trees widen the tree instead of truncating;
    // the M2 scroller pans it sideways (overflow-y-auto implies x auto).
    <div data-menu-tree className="px-3 py-2 space-y-1.5 outline-none min-h-full max-md:w-max max-md:min-w-full" tabIndex={0} onKeyDown={handleTreeKeyDown}
      onContextMenu={e => {
        if (e.defaultPrevented || readOnly) return
        e.preventDefault()
        openCtxMenu(e, '/', root)
      }}>
      {removingPaths.size > 0 && (
        <div role="status" aria-live="polite" className="space-y-1 rounded-md border bg-muted/50 p-2 text-xs">
          {[...removingPaths].map(([path, message]) => (
            <div key={path} className="flex items-start gap-2">
              <RefreshCw className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
              <span className="min-w-0"><span className="block">{message}</span><span className="block truncate text-muted-foreground" title={path}>{path}</span></span>
            </div>
          ))}
        </div>
      )}
      {!readOnly && (
        <div className="flex items-center justify-end px-1 pb-0.5 text-[10px]">
          <button
            type="button"
            onClick={toggleCopyMode}
            title="Toggle drag-drop mode (or hold Ctrl / Alt while dragging)"
            className={cn(
              'px-2 py-0.5 rounded-full border transition-colors select-none',
              copyModeSticky
                ? 'border-success bg-success/15 text-success dark:text-success'
                : 'border-border text-muted-foreground hover:bg-muted',
            )}
          >
            {copyModeSticky ? 'Drag → Copy' : 'Drag → Move'}
          </button>
          {onMergeDown && !isBackendsTree && !copyModeSticky && (
            <button
              type="button"
              onClick={() => setMergeDownOnMove(v => { mergeDownOnMoveRef.current = !v; return !v })}
              title="When moving a layer, also merge it into its new ancestors so the new path lists its documents"
              className={cn(
                'ml-1 px-2 py-0.5 rounded-full border transition-colors select-none',
                mergeDownOnMove
                  ? 'border-info bg-info/15 text-info dark:text-info'
                  : 'border-border text-muted-foreground hover:bg-muted',
              )}
            >
              {mergeDownOnMove ? '+ merge down' : 'merge down: off'}
            </button>
          )}
        </div>
      )}
      {hasSelection && (
        <div className="flex items-center justify-between px-1 pb-1 text-[10px] text-muted-foreground">
          <span>
            {sourceLayer
              ? `Source: ${sourceLayer.path} · ${targetLayers.size} target(s)`
              : 'Select source with ⌃-click'}
          </span>
          <button
            type="button"
            className="hover:text-foreground underline"
            onClick={() => { setSourceLayer(null); setTargetLayers(new Map()) }}
          >
            clear
          </button>
        </div>
      )}

      {/* Root "/" node — always shown, children indented below */}
      <div
        data-active={(selectedPath === '/' && !contentPath) || undefined}
        className={cn(
          'group relative flex min-h-11 items-center gap-2 rounded-(--card-radius) px-3 py-2.5 cursor-pointer transition-all select-none',
          'shadow-elevation-3 hover:shadow-elevation-4 text-sm',
          selectedPath === '/' && !contentPath ? 'bg-primary/[0.06]' : 'bg-card hover:bg-primary/[0.04]',
          dragOverPath === '/' && !readOnly && !isCopyDrag && 'ring-2 ring-info bg-info-subtle/50',
          dragOverPath === '/' && !readOnly && isCopyDrag && 'ring-2 ring-success bg-success-subtle/50',
        )}
        style={{ borderRight: '4px solid transparent' }}
        onClick={() => handleSelect('/')}
        onDragEnter={e => { if (!readOnly) handleDragEnter('/', e) }}
        onDragOver={e => { if (!readOnly) handleDragOver('/', e) }}
        onDragLeave={e => handleDragLeave('/', e)}
        onDrop={e => { if (!readOnly) handleDrop('/', e) }}
        onContextMenu={e => {
          if (!readOnly && onInsertPath) {
            e.preventDefault()
            // use root as a pseudo-node for ctx menu
            const pseudoNode = { id: '', name: '/', label: '/', type: 'root', description: '', color: null, locked: false, children: [] } as unknown as TreeNode
            setCtxMenu({ x: e.clientX, y: e.clientY, path: '/', node: pseudoNode })
          }
        }}
      >
        <ChevronDown className="w-4 h-4 shrink-0 text-muted-foreground" />
        <span className="flex-1 font-medium truncate">
          / {rootLabel && <span className="text-muted-foreground font-normal">[{rootLabel}]</span>}
        </span>
        {!readOnly && onInsertPath && (
          <button
            type="button"
            className="shrink-0 reveal-on-hover p-1 rounded hover:bg-muted-foreground/10 text-muted-foreground"
            onClick={e => {
              e.stopPropagation()
              const pseudoNode = { id: '', name: '/', label: '/', type: 'root', description: '', color: null, locked: false, children: [] } as unknown as TreeNode
              setCtxMenu({ x: e.clientX, y: e.clientY, path: '/', node: pseudoNode })
            }}
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Children indented under root */}
      <div className={accordion ? 'mt-1.5 border-t border-border/60' : 'ml-[22px] mt-1.5 space-y-1.5'}>
        {inlineCreateParent === '/' && (
          <InlineCreateInput
            onConfirm={name => handleConfirmCreate('/', name)}
            onCancel={handleCancelCreate}
          />
        )}
        {root.children?.map((child, index) => (
          <CardNode
            key={child.id || child.name}
            node={child}
            parentPath="/"
            depth={0}
            isLast={index === (root.children?.length ?? 0) - 1}
            {...cardProps}
          />
        ))}
        {(!root.children?.length && inlineCreateParent !== '/') && (
          <div className="px-2 py-1.5 text-xs text-muted-foreground">Empty tree</div>
        )}
      </div>

      {ctxMenu && selectedPaths.size > 1 && selectedPaths.has(ctxMenu.path) ? (
        <ContextMenuShell x={ctxMenu.x} y={ctxMenu.y} onClose={() => setCtxMenu(null)} className="min-w-44 rounded-md border bg-popover p-1 shadow-elevation-3">
          <div className="px-3 py-1.5 text-xs text-muted-foreground">{selectedPaths.size} folders selected</div>
          <button type="button" className="block w-full px-3 py-1.5 text-left text-xs hover:bg-accent" onClick={() => {
            void navigator.clipboard?.writeText([...selectedPaths].join('\n'))
            setCtxMenu(null)
          }}>Copy paths</button>
          {!readOnly && !isBackendsTree && onRemovePath && <button type="button" className="block w-full px-3 py-1.5 text-left text-xs text-destructive hover:bg-accent" onClick={() => {
            setCtxMenu(null)
            const paths = topLevelTreeSelection(selectedPaths)
            if (!confirm(`Remove ${selectedPaths.size} selected folders and their children?\n${paths.join('\n')}`)) return
            void (async () => {
              for (const path of paths) await handleRemovePath(path, true)
              setSelectedPaths(new Set())
            })().catch(error => alert(error instanceof Error ? error.message : String(error)))
          }}>Remove folders…</button>}
          <button type="button" className="block w-full px-3 py-1.5 text-left text-xs hover:bg-accent" onClick={() => { setSelectedPaths(new Set()); setCtxMenu(null) }}>Clear selection</button>
        </ContextMenuShell>
      ) : ctxMenu && (
        <CtxMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          node={ctxMenu.node}
          path={ctxMenu.path}
          isBackendsTree={isBackendsTree}
          backends={backends}
          isDirectoryTree={treeName === 'directory'}
          onClose={() => setCtxMenu(null)}
          onShowContent={ctxMenu.node.metadata?.backendTrash ? onSelect : onShowContent}
          onRestoreTrash={!readOnly ? onRestoreTrash : undefined}
          onDiscardTrash={!readOnly ? onDiscardTrash : undefined}
          onOpenToSide={onOpenToSide ? (path) => onOpenToSide(path, treeName) : undefined}
          sourceLayer={sourceLayer}
          targetLayers={targetLayers}
          clipboard={clipboard}
          onStartInlineCreate={(path) => setInlineCreateParent(path)}
          onChangeIcon={onUpdateNode ? () => openPicker({ clientX: ctxMenu.x, clientY: ctxMenu.y, stopPropagation: () => {} } as React.MouseEvent, ctxMenu.path, ctxMenu.node) : undefined}
          onNewCanvas={onNewCanvas}
          onAddDocument={!readOnly ? onAddDocument : undefined}
          onShareCanvas={onShareCanvas}
          onImportDocuments={!readOnly ? onImportDocuments : undefined}
          onExportDocuments={onExportDocuments}
          onExportSubtree={onExportSubtree}
          onImportSubtree={!readOnly ? onImportSubtree : undefined}
          onRemove={!readOnly && onRemovePath && ![...removingPaths.keys()].some(p => p === ctxMenu.path || p.startsWith(ctxMenu.path + '/') || ctxMenu.path.startsWith(p + '/')) ? handleRemovePath : undefined}
          onRename={!readOnly ? onRenamePath : undefined}
          onLock={!readOnly ? onLockLayer : undefined}
          onUnlock={!readOnly ? onUnlockLayer : undefined}
          onDestroy={!readOnly ? onDestroyLayer : undefined}
          onMerge={!readOnly ? onMergeLayer : undefined}
          onSubtract={!readOnly ? onSubtractLayer : undefined}
          onMergeDown={!readOnly ? onMergeDown : undefined}
          onSubtractDown={!readOnly ? onSubtractDown : undefined}
          canResyncBackend={canResyncBackend}
          onResyncBackend={onResyncBackend}
          onFileInto={readOnly ? undefined : onFileInto}
          onStoreOnBackend={readOnly ? undefined : onStoreOnBackend}
          onFolderRule={readOnly ? undefined : onFolderRule}
          onDownloadRule={readOnly ? undefined : onDownloadRule}
          renderStorageMenu={readOnly ? undefined : renderStorageMenu}
          onRenameBackendFolder={onRenameBackendFolder}
          onDeleteBackendFolder={!readOnly && onDeleteBackendFolder && ![...removingPaths.keys()].some(p => p === ctxMenu.path || p.startsWith(ctxMenu.path + '/') || ctxMenu.path.startsWith(p + '/')) ? path => handleRemovePath(path, true) : undefined}
          onCopy={path => copyPath(path, 'copy')}
          onCut={path => copyPath(path, 'cut')}
          onPaste={handlePaste}
          pastedDocumentIds={pastedDocumentIds}
          onPasteDocuments={onPasteDocuments}
          isPinned={isPathPinned ? isPathPinned(ctxMenu.path) : false}
          onTogglePin={onTogglePin ? () => onTogglePin(ctxMenu.path, ctxMenu.node) : undefined}
          onEditFolder={!readOnly && !isBackendsTree && onEditFolder ? () => onEditFolder(ctxMenu.path) : undefined}
        />
      )}

      {picker && onUpdateNode && (
        <LayerIconPicker
          x={picker.x}
          y={picker.y}
          current={styleOverrides.get(picker.path) ?? getLayerStyle(picker.node)}
          onChange={handleStyleChange}
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  )
}
