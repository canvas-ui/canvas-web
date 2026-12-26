import { useCreateCanvas } from '@/hooks/useCreateCanvas'
import { matchSplitKey, splitActions, splitOrder, useSplitKeys, type SplitAction, type SplitControls } from '@/lib/split-shortcuts'
import { EMAIL_SCHEMA } from '@/components/renderers/types'
import { EmailSummary } from './email-summary'
import { DownloadLinkDialog, type LinkToDownload } from './DownloadLinkDialog'
import { linkUrlOf } from '@/lib/link-url'
import { canSaveToFolder, downloadDocuments, keepContentTicket, saveDocumentsToFolder, setDragOutData } from '@/services/document-files'
import { RelationSearchSuggestions } from './relation-search-suggestions'
import { useContentWindow } from './content-window-context'
import { useTileStyle } from '@/lib/tile-style'
import './document-tiles.css'
import { DocumentReadingLayout } from './document-reading-layout'
import './document-list-toolbar.css'
import { runBackendDeletionBatch } from '@/lib/backend-transfer-batch'
import { splitBackendsPath } from '@/lib/rule-paths'
import { useTreeOperations } from '@/hooks/useTreeOperations'
import { enqueueUpload } from '@/components/toolbox/add/upload-manager'
import { documentType, groupByDocumentType } from '@/lib/document-sort'
import { parseDocumentIdQuery } from '@/lib/document-id-query'
import { backendTransferFailureMessage } from '@/lib/backend-transfer-errors'
import { useLongPressContextMenu } from '@/hooks/use-long-press-context-menu'
import { selectDocumentRange } from '@/lib/document-selection'
import { DocumentRuleDialog } from '@/components/workspace/document-rule-dialog'
import { DocumentSelectionArea } from './document-selection-area'
import { CopyToWorkspacePanel } from '@/components/menu/shared/CopyToWorkspacePanel'
import { BulkEditDialog } from './BulkEditDialog'
import { Document, TreeNode } from '@/types/workspace'
import { File, LayoutDashboard, FolderPlus, FileJson, Calendar, CalendarDays, Tags, Hash, Eye, ExternalLink, Globe, X, Trash2, Copy, Move, Clipboard, CheckSquare, Square, Download, Upload, Search, Save, ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Scissors, Link, Link2, Pencil, PanelRight, FileSearch, LayoutGrid, LayoutList, MoreVertical, MoreHorizontal, Play, Table as TableIcon, HardDrive, ArrowRightLeft, Loader2, Folder, FolderOpen, CornerLeftUp, Plus, Sparkles, Send, Mail, MessageCircle, Share2, Pin, PinOff } from 'lucide-react'
import { LinkToCard, type LinkToTarget, type LinkToRelation } from '@/components/menu/shared/LinkToCard'
import { VIRTUAL_TREE_TABS } from '@/components/menu/shared/tree-picker-utils'
import { DocumentActionDialog } from './document-action-dialog'
import { isSameDocumentFolder, type DocumentDragPayload } from '@/lib/document-drag'
import { BackendActionCard, type BackendTransferConfirmOptions } from '@/components/menu/shared/BackendActionCard'
import { PickDocumentsCard } from '@/components/menu/shared/PickDocumentsCard'
import { transferDocumentsToBackends, createDocumentRelations, backendFolderTarget, treeTypeForName, listWorkspacePins, isDocumentPin, pinWorkspaceDocument, unpinWorkspacePin, type BackendTransferMode } from '@/services/workspace'
import { publishDocumentSequence } from '@/lib/document-sequence'
import { useToastHelpers } from '@/hooks/useToastHelpers'
import { useToast } from '@/components/ui/use-toast'
import { useSideView } from '@/components/shell/use-side-view'
import { useState, useCallback, useMemo, useEffect, useRef, useDeferredValue } from 'react'
import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { portableDocument } from '@/lib/document-export'
import Fuse from 'fuse.js'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  SortableTableHead,
} from '@/components/ui/table'
import { useSortableData } from '@/components/ui/use-sortable-data'
import { Button } from '@/components/ui/button'
import { ActionMenuHost, anchorFromElement, dispatchActionShortcut, formatShortcut, isMenuKey, isTextInteraction, type ActionAnchor, type ActionItem } from '@/components/common/action-menu'
import { FILE_SCHEMA, getExternalUrl, getDocumentDisplayInfo, getLocationFilename } from '@/lib/document-display'
import { MESSAGE_DRIVER_LABELS, sendingAccounts, type MessageAccount } from '@/services/messages'
import { MessageComposerDialog } from './MessageComposerDialog'
import { announceRelationsChanged } from '@/lib/relation-events'
import { ObjectPropertiesModal } from '@/components/object-card/ObjectPropertiesModal'
import { useMirrorSaveState } from '@/lib/remote-mirror'
import { usePublicShareCode } from '@/components/renderers/public-share'
import { useDocumentThumbnail } from '@/components/renderers/useDocumentThumbnail'
import { useDocumentBlobUrl, useDocumentStreamSrc } from '@/components/renderers/useDocumentBlobUrl'
import { DocumentIcon } from '@/components/common/DocumentIcon'
import { TimelineSortControl } from '@/components/canvas/widgets/sort-control'
import type { ToolboxSort } from '@/types/workspace'
import { useToolboxOptional } from '@/components/toolbox/use-toolbox'
import { groupByDate, documentTimelineDate } from '@/lib/date-groups'
import { MarkdownView } from './markdown-view'
import { FolderContextMenu } from '@/components/workspaces/FolderContextMenu'
import { classifyMime } from '@/components/renderers/types'

// The messaging route takes at most this many files per message.
const MAX_SEND_FILES = 8

interface DocumentListProps {
  readingPane?: boolean
  documents: Document[]
  isLoading: boolean
  contextPath: string
  treeName?: string
  workspaceId?: string
  totalCount: number
  onRemoveDocument?: (documentId: number) => void
  onDeleteDocument?: (documentId: number) => void
  onDestroyDocument?: (documentId: number) => void
  onRemoveDocuments?: (documentIds: number[]) => void
  onDeleteDocuments?: (documentIds: number[]) => void
  onDestroyDocuments?: (documentIds: number[]) => void
  onCopyDocuments?: (documentIds: number[]) => void
  onCutDocuments?: (documentIds: number[]) => void
  onPasteDocuments?: (path: string, documentIds: number[], options?: DocumentPasteOptions) => Promise<boolean>
  onImportDocuments?: (documents: Record<string, unknown>[], contextPath: string) => Promise<boolean>
  splitControls?: SplitControls
  onSelectionChange?: (documentIds: number[]) => void
  pastedDocumentIds?: number[]
  viewMode?: 'card' | 'table' | 'tile'
  // When true, the list shows a table/tile/card view switcher and remembers the
  // choice in localStorage (the main folder browser). Widgets that hardcode a
  // viewMode leave this off and stay fixed.
  allowViewToggle?: boolean
  activeContextUrl?: string
  currentContextUrl?: string
  // Pagination props
  currentPage?: number
  pageSize?: number
  onPageChange?: (page: number) => void
  onPageSizeChange?: (pageSize: number) => void
  onPurgeDocuments?: () => void
  disablePurgeDocuments?: boolean
  externalSearchQuery?: string
  toolbarActions?: React.ReactNode
  backendSearchQueries?: string[]
  onBackendSearch?: (query: string) => void
  onRemoveBackendQuery?: (index: number) => void
  // Server-side view order (timeline sort). When onServerSortChange is provided
  // the toolbar shows a sort control; the choice reorders the whole result set
  // (across pages) and, on canvas save, persists into the canvas querySpec.
  serverSort?: ToolboxSort
  onServerSortChange?: (sort: ToolboxSort) => void
  // Document scope: 'path' lists the selected tree path; 'workspace' lists every doc.
  scope?: 'path' | 'workspace'
  onScopeChange?: (scope: 'path' | 'workspace') => void
  canSaveChanges?: boolean
  isSavingChanges?: boolean
  onSaveChanges?: () => Promise<void> | void
  // When provided, enables "Link to…" — links selected documents to chosen tree
  // paths (via onPasteDocuments with move:false). Hidden when absent.
  linkTree?: TreeNode | null
  // File-manager folders rendered ABOVE the documents (directories or context
  // layers). The caller derives them from the tree it already holds — synapsd keeps folders
  // and documents as separate primitives on purpose, so the list composes them
  // here, exactly like the WebDAV/FUSE renderers do. Hidden while a local
  // search query is typed (folders are not searched).
  folderActions?: React.ReactNode
  folders?: FolderEntry[]
  // Navigate the content area to a folder (also used by the ".." parent row).
  onOpenFolder?: (path: string) => void
}

export interface FolderEntry {
  name: string
  path: string
  label?: string
  color?: string | null
  // Number of child folders — shown as a hint so an empty-looking folder
  // that only holds subfolders is not mistaken for an empty one.
  childCount?: number
  // The synthetic parent entry (".."), rendered first. Dropping documents on
  // it links them into the parent folder like any other folder entry.
  isParent?: boolean
}

export interface DocumentPasteOptions {
  move?: boolean
  sourcePath?: string
  sourceTreeName?: string
  // Explicit paste target tree. Set by "Link to…", where the destination tree
  // is chosen in the LinkToCard and differs from whatever tree is currently in
  // view (e.g. linking out of a read-only backends path into a context tree).
  // Falls back to the current view's tree when unset.
  targetTreeName?: string
  targetTreeType?: 'context' | 'directory'
}

interface DocumentRowProps {
  document: Document
  isSelected?: boolean
  workspaceId?: string
  onSelect?: (documentId: number, isSelected: boolean, isCtrlClick: boolean, isShiftClick?: boolean) => void
  onOpenToSide?: (document: Document) => void
  onRightClick?: (event: React.MouseEvent, documentId: number) => void
  // The row's "⋯" button: opens the list's shared action menu for this row.
  onOpenActions?: (anchorEl: HTMLElement, documentId: number) => void
  onDragStart?: (event: React.DragEvent, documentId: number) => void
}

type DocumentTableRowProps = DocumentRowProps

interface ExportModalProps {
  isOpen: boolean
  onClose: () => void
  documents: Document[]
  selectedDocuments: Set<number>
}

interface ImportModalProps {
  isOpen: boolean
  onClose: () => void
  onImport: (documents: Record<string, unknown>[]) => Promise<boolean>
}

function ExportModal({ isOpen, onClose, documents, selectedDocuments }: ExportModalProps) {
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle')

  if (!isOpen) return null

  const handleClose = () => {
    setCopyStatus('idle')
    onClose()
  }

  const documentsToExport = selectedDocuments.size > 0
    ? documents.filter(doc => selectedDocuments.has(doc.id))
    : documents

  const exportData = documentsToExport.map(portableDocument)

  const jsonString = JSON.stringify(exportData, null, 2)

  const copyToClipboard = async () => {
    try {
      await navigator.clipboard.writeText(jsonString)
      setCopyStatus('copied')
      setTimeout(() => setCopyStatus('idle'), 2000)
    } catch (err) {
      console.error('Failed to copy to clipboard:', err)
      setCopyStatus('error')
      setTimeout(() => setCopyStatus('idle'), 2000)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey) {
      if (e.key === 'a') {
        e.preventDefault()
        const selection = window.getSelection()
        const range = document.createRange()
        range.selectNodeContents(e.currentTarget)
        selection?.removeAllRanges()
        selection?.addRange(range)
      } else if (e.key === 'c') {
        copyToClipboard()
      }
    }
  }

  return (
    <DocumentActionDialog label="Export Documents" onClose={handleClose}>
        <div className="flex h-full min-h-0 flex-col p-4 sm:p-6">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="text-2xl font-bold">Export Documents</h2>
              <p className="text-muted-foreground">
                Exporting {documentsToExport.length} document{documentsToExport.length !== 1 ? 's' : ''}
                {copyStatus === 'copied' && <span className="text-success ml-2">✓ Copied to clipboard!</span>}
                {copyStatus === 'error' && <span className="text-destructive ml-2">✗ Failed to copy</span>}
              </p>
            </div>
            <button onClick={handleClose} className="p-2 hover:bg-muted rounded-sm" title="Close">✕</button>
          </div>

          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <h3 className="font-semibold">JSON Data (Press Ctrl+A to select all, Ctrl+C to copy)</h3>
                <Button onClick={copyToClipboard} size="sm" className="flex items-center gap-2">
                  <Copy className="h-4 w-4" />
                  Copy to Clipboard
                </Button>
              </div>
            <textarea
              className="w-full min-h-24 flex-1 p-4 bg-muted border rounded-lg text-sm font-mono resize-none focus:outline-none focus:ring-2 focus:ring-primary"
              value={jsonString}
              readOnly
              autoFocus
              onKeyDown={handleKeyDown}
              onFocus={(e) => e.target.select()}
            />
            </div>
          </div>

          <div className="mt-8 pt-4 border-t flex justify-end gap-2">
            <Button variant="outline" onClick={() => {
              const url = URL.createObjectURL(new Blob([jsonString], { type: 'application/json' }))
              const link = window.document.createElement('a')
              link.href = url
              link.download = 'canvas-documents.json'
              link.click()
              setTimeout(() => URL.revokeObjectURL(url), 1000)
            }}>Download JSON</Button>
            <Button onClick={handleClose}>Close</Button>
          </div>
        </div>
    </DocumentActionDialog>
  )
}

function ImportModal({ isOpen, onClose, onImport }: ImportModalProps) {
  const [jsonInput, setJsonInput] = useState('')
  const [isImporting, setIsImporting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!isOpen) return null

  const validateAndImport = async () => {
    setError(null)
    if (!jsonInput.trim()) {
      setError('Please enter JSON data')
      return
    }

    try {
      const parsed = JSON.parse(jsonInput)
      const documents = Array.isArray(parsed) ? parsed : [parsed]

      // Validate document structure
      for (const doc of documents) {
        if (!doc || typeof doc !== 'object' || !doc.schema || !doc.data) {
          setError('Each document must have "schema" and "data" fields')
          return
        }
      }

      setIsImporting(true)
      const success = await onImport(documents)
      if (success) {
        setJsonInput('')
        onClose()
      } else {
        setError('Failed to import documents')
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Import failed')
    } finally {
      setIsImporting(false)
    }
  }

  const handleClose = () => {
    setJsonInput('')
    setError(null)
    onClose()
  }

  return createPortal(
    <div role="dialog" aria-modal="true" className="fixed inset-0 bg-scrim flex items-center justify-center z-50 p-4 max-md:p-2">
      <div className="bg-background border rounded-(--panel-radius) max-w-3xl w-full max-h-viewport-card overflow-y-auto max-md:h-full max-md:max-h-none max-md:max-w-none">
        <div className="p-6">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="text-2xl font-bold">Import Documents</h2>
              <p className="text-muted-foreground">
                Paste JSON data or choose a document export file
              </p>
            </div>
            <button onClick={handleClose} className="p-2 hover:bg-muted rounded-sm" title="Close">✕</button>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-2">
                JSON Data (single document or array of documents)
              </label>
              <textarea
                value={jsonInput}
                onChange={(e) => setJsonInput(e.target.value)}
                className="w-full h-64 p-3 border rounded-lg font-mono text-sm"
                placeholder='[{"schema": "data/schema/tab", "schemaVersion": "2.0", "data": {...}, "metadata": {...}}]'
                disabled={isImporting}
                autoFocus
              />
            </div>

            {error && (
              <div className="text-sm text-destructive bg-destructive/10 p-3 rounded-lg border">
                {error}
              </div>
            )}

            <div className="text-xs text-muted-foreground">
              <p><strong>Format:</strong> Each document must have "schema", "schemaVersion", "data", and "metadata" fields.</p>
              <p><strong>Example schemas:</strong> "data/schema/tab", "data/schema/file", etc.</p>
            </div>
          </div>

          <label className="mt-4 block text-sm">
            Import JSON file
            <input type="file" accept=".json,application/json" disabled={isImporting} className="mt-2 block w-full text-sm" onChange={event => {
              const file = event.target.files?.[0]
              if (file) void file.text().then(text => { setJsonInput(text); setError(null) }).catch(error => setError(String(error)))
            }} />
          </label>
          <div className="mt-8 pt-4 border-t flex justify-between">
            <Button variant="outline" onClick={handleClose} disabled={isImporting}>
              Cancel
            </Button>
            <Button onClick={validateAndImport} disabled={isImporting || !jsonInput.trim()}>
              {isImporting ? 'Importing...' : 'Import Documents'}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    window.document.body,
  )
}

/*
 * A document synced from a connector is written to its SOURCE before the local
 * mirror moves — a GitHub round trip, not a local save — so a row can sit in
 * flight for a second or more. Rows dim while that happens and this names what
 * they are waiting on; without it the list just looks unresponsive.
 */
function ReplicatingBadge({ document }: { document: Document }) {
  const { replicating, label } = useMirrorSaveState(document)
  if (!replicating) return null
  return (
    <span
      role="status"
      className="inline-flex shrink-0 items-center gap-1 rounded-full border bg-muted/60 px-2 py-0.5 text-[11px] font-normal text-muted-foreground"
    >
      <Loader2 className="h-3 w-3 animate-spin" />{label}
    </span>
  )
}

// Keyboard-fired contextmenu events (Menu key) can arrive without a pointer
// position — anchor those to the element itself.
function menuAnchor(event: React.MouseEvent): ActionAnchor {
  return event.clientX || event.clientY
    ? { x: event.clientX, y: event.clientY }
    : anchorFromElement(event.currentTarget as Element, 'inside')
}

// The one per-row affordance: everything else lives in the shared action menu
// (right-click / long-press / Shift+F10 open the same list).
function RowActionsButton({ documentId, onOpenActions, className }: { documentId: number; onOpenActions?: DocumentRowProps['onOpenActions']; className?: string }) {
  if (!onOpenActions) return null
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onOpenActions(e.currentTarget, documentId) }}
      className={`rounded-sm p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground ${className ?? ''}`}
      title="Actions"
      aria-label="Document actions"
      aria-haspopup="menu"
    >
      <MoreVertical className="h-4 w-4" />
    </button>
  )
}

// Enter on a focused row/card/tile = click it (open). Space toggles selection.
function rowKeyDown(event: React.KeyboardEvent, onActivate: () => void, onToggle?: () => void) {
  if (event.target !== event.currentTarget) return
  if (event.key === 'Enter') { event.preventDefault(); onActivate() }
  else if (event.key === ' ' && onToggle) { event.preventDefault(); onToggle() }
}

function ExternalDocumentLink({ document }: { document: Document }) {
  const url = getExternalUrl(document)
  return url ? <a href={url} target="_blank" rel="noopener noreferrer" title="Open original in browser" aria-label="Open original in browser"
    className="shrink-0 rounded p-1 text-muted-foreground hover:text-foreground" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
    <ExternalLink className="h-3.5 w-3.5" />
  </a> : null
}

function DocumentTableRow({ document, isSelected, workspaceId, onSelect, onRightClick, onOpenActions, onDragStart }: DocumentTableRowProps) {
  const reader = useSideView()
  const reading = reader.alwaysOn && reader.entry?.workspaceId === workspaceId && reader.entry?.document.id === document.id
  const longPressMenu = useLongPressContextMenu()
  const [showDetailModal, setShowDetailModal] = useState(false)
  const { replicating } = useMirrorSaveState(document)

  const display = getDocumentDisplayInfo(document)
  // Same preview pipeline as the card/tile views: images (incl. drawings) and
  // PDFs get a small thumbnail in the Type cell, everything else the icon.
  const isImage = isImageDocument(document)
  const hasThumb = isImage || isPdfDocument(document)
  const { blobUrl: cellThumbUrl } = useDocumentThumbnail(workspaceId ?? '', document.id, 128, { enabled: hasThumb, blobFallback: isImage, version: document.checksumArray?.[0] ?? null })

  const handleDragStart = (e: React.DragEvent) => {
    onDragStart?.(e, document.id);
  }

  const formatDate = (dateString: string) => new Date(dateString).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

  const getPrimaryChecksum = () => {
    // Array position encodes primacy (matches synapsd's getPrimaryChecksum).
    const primary = document.checksumArray?.[0]
    if (primary) { const [algo, hash] = primary.split('/'); if (hash) return { algo, hash: hash.substring(0, 8) + '...' } }
    return null
  }

  const primaryChecksum = getPrimaryChecksum()

  const handleDocumentClick = (e: React.MouseEvent) => {
    const isCtrlClick = e.ctrlKey || e.metaKey
    if (e.shiftKey && onSelect) { e.preventDefault(); window.getSelection()?.removeAllRanges(); onSelect(document.id, true, isCtrlClick, true); return }
    if (onSelect) {
      if (isCtrlClick) {
        // For ctrl+click, toggle selection state
        onSelect(document.id, !isSelected, isCtrlClick)
      } else {
        // For regular click, always select this document (and clear others)
        onSelect(document.id, true, isCtrlClick)
      }
    }
    if (!isCtrlClick) {
      setShowDetailModal(true)
    }
  }


  const handleRightClick = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation() // Prevent bubbling to empty area handler
    if (onSelect && !isSelected) { onSelect(document.id, true, false) }
    onRightClick?.(e, document.id)
  }

  return (
    <>
      <TableRow
        tabIndex={0}
        data-document-id={document.id}
        data-reading={reading || undefined}
        aria-selected={!!isSelected}
        onKeyDown={(e) => rowKeyDown(e, () => setShowDetailModal(true), () => onSelect?.(document.id, !isSelected, true))}
        className={`data-[reading=true]:bg-accent data-[reading=true]:text-accent-foreground cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring transition-opacity ${replicating ? 'opacity-60' : ''} ${isSelected ? 'bg-info-subtle hover:bg-info-subtle' : 'hover:bg-muted/50'}`}
        onClick={handleDocumentClick}
        {...longPressMenu}
        onContextMenu={handleRightClick}
        draggable
        onDragStart={handleDragStart}
      >
        <TableCell className="w-10" onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            className="h-4 w-4 cursor-pointer accent-primary align-middle"
            checked={!!isSelected}
            onClick={e => { e.stopPropagation(); onSelect?.(document.id, e.currentTarget.checked, true, e.shiftKey) }}
            onChange={() => {}}
          />
        </TableCell>
        <TableCell className="w-12">
          {cellThumbUrl
            ? <img src={cellThumbUrl} alt="" className="h-8 w-8 rounded-md border object-cover" />
            : <DocumentIcon document={document} chip />}
        </TableCell>
        {/* `w-full max-w-0`: a table cell sizes to its MIN-CONTENT width, and
            `truncate` (white-space: nowrap) makes that the full title string —
            which pushed the table past a phone's viewport and clipped the
            Actions column off-screen. max-w-0 lets the cell shrink; w-full then
            hands it whatever the fixed-width columns leave over. Wider panes
            show the other columns and cap the title at max-w-xs. */}
        <TableCell className="font-medium w-full max-w-0 @min-[42rem]/files:w-auto @min-[42rem]/files:max-w-xs">
          {document.schema === EMAIL_SCHEMA ? <EmailSummary data={document.data} display={display} /> : (
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate" title={display.title}>{display.title}</span>
                <ExternalDocumentLink document={document} />
                <ReplicatingBadge document={document} />
              </div>
              {display.subtitle && display.subtitle !== display.title && (
                <div className="truncate text-xs text-muted-foreground" title={display.subtitle}>{display.subtitle}</div>
              )}
            </div>
          )}
        </TableCell>
        <TableCell className="hidden @min-[42rem]/files:table-cell"><span className="px-2 py-1 text-xs bg-muted rounded border">{display.schemaLabel}</span></TableCell>
        <TableCell className="hidden text-xs text-muted-foreground @min-[60rem]/files:table-cell">{document.id}</TableCell>
        <TableCell className="hidden text-xs text-muted-foreground @min-[60rem]/files:table-cell">{primaryChecksum && (<span className="font-mono" title={`${primaryChecksum.algo} checksum`}>{primaryChecksum.hash}</span>)}</TableCell>
        <TableCell className="hidden text-xs text-muted-foreground @min-[32rem]/files:table-cell">{formatDate(document.createdAt)}</TableCell>
        <TableCell className="w-12 text-right">
          <RowActionsButton documentId={document.id} onOpenActions={onOpenActions} />
        </TableCell>
      </TableRow>
      <ObjectPropertiesModal document={document} isOpen={showDetailModal} onClose={() => setShowDetailModal(false)} workspaceId={workspaceId} />
    </>
  )
}

function DocumentRow({ document, isSelected, workspaceId, onSelect, onRightClick, onOpenActions, onDragStart }: DocumentRowProps) {
  const reader = useSideView()
  const reading = reader.alwaysOn && reader.entry?.workspaceId === workspaceId && reader.entry?.document.id === document.id
  const longPressMenu = useLongPressContextMenu()
  const [showDetailModal, setShowDetailModal] = useState(false)
  const isTabDocument = document.schema === 'data/schema/tab'
  const { replicating } = useMirrorSaveState(document)
  const display = getDocumentDisplayInfo(document)
  const isImage = isImageDocument(document)
  const isVideo = isVideoDocument(document)
  const hasThumb = isImage || isPdfDocument(document) || isVideo
  // Larger card previews use the same cached posters as tiles.
  const { blobUrl: rowThumbUrl, loading: rowThumbLoading } = useDocumentThumbnail(workspaceId ?? '', document.id, 512, { enabled: hasThumb, blobFallback: isImage, version: document.checksumArray?.[0] ?? null })

  const handleDragStart = (e: React.DragEvent) => {
    onDragStart?.(e, document.id);
  }

  const formatDate = (dateString: string) => new Date(dateString).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

  const getPrimaryChecksum = () => { const primary = document.checksumArray?.[0]; if (primary) { const [algo, hash] = primary.split('/'); if (hash) return { algo, hash: hash.substring(0, 8) + '...' } } return null }

  const primaryChecksum = getPrimaryChecksum()

  const handleDocumentClick = (e: React.MouseEvent) => {
    const isCtrlClick = e.ctrlKey || e.metaKey
    if (e.shiftKey && onSelect) { e.preventDefault(); window.getSelection()?.removeAllRanges(); onSelect(document.id, true, isCtrlClick, true); return }
    if (onSelect) {
      if (isCtrlClick) {
        // For ctrl+click, toggle selection state
        onSelect(document.id, !isSelected, isCtrlClick)
      } else {
        // For regular click, always select this document (and clear others)
        onSelect(document.id, true, isCtrlClick)
      }
    }
    if (!isCtrlClick) setShowDetailModal(true)
  }


  const handleRightClick = (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); if (onSelect && !isSelected) { onSelect(document.id, true, false) } onRightClick?.(e, document.id) }

  return (
    <>
      <div
        tabIndex={0}
        data-document-id={document.id}
        data-reading={reading || undefined}
        aria-selected={!!isSelected}
        onKeyDown={(e) => rowKeyDown(e, () => setShowDetailModal(true), () => onSelect?.(document.id, !isSelected, true))}
        className={`data-[reading=true]:bg-accent data-[reading=true]:border-primary border rounded-(--card-radius) p-4 transition cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring ${replicating ? 'opacity-60' : ''} ${isSelected ? 'bg-info-subtle border-info ring-1 ring-info' : ''} ${isTabDocument && !isSelected ? 'hover:bg-info-subtle hover:border-info' : !isSelected ? 'hover:bg-accent/50' : ''}`}
        onClick={handleDocumentClick}
        {...longPressMenu}
        onContextMenu={handleRightClick}
        draggable
        onDragStart={handleDragStart}
      >
        <div className="flex items-start justify-between gap-4">
          {document.schema === EMAIL_SCHEMA ? (
            <>
              <DocumentIcon document={document} chip />
              <EmailSummary data={document.data} display={display} />
              <ReplicatingBadge document={document} />
            </>
          ) : <>
            {hasThumb && (
              <div className="relative h-32 w-40 max-w-[40%] sm:h-40 sm:w-56 shrink-0 overflow-hidden rounded-md border bg-muted/40">
                {rowThumbUrl ? (
                  <img src={rowThumbUrl} alt={display.title} loading="lazy" className="h-full w-full object-cover" />
                ) : isVideo && workspaceId && !rowThumbLoading ? (
                  <TileVideoPreview workspaceId={workspaceId} documentId={document.id} fallback={<DocumentIcon document={document} />} />
                ) : rowThumbLoading ? (
                  <div className="h-full w-full animate-pulse bg-muted/60" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center"><DocumentIcon document={document} /></div>
                )}
                {isVideo && <Play className="pointer-events-none absolute bottom-2 right-2 h-5 w-5 rounded bg-scrim text-scrim-foreground" />}
              </div>
            )}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-2 overflow-hidden">
                <DocumentIcon document={document} chip />
                <h4 className="font-medium truncate min-w-0 flex-1 max-w-[640px]" title={display.title}>{display.title}</h4>
                <ExternalDocumentLink document={document} />
                <span className="ml-auto px-2 py-0.5 text-xs bg-muted text-muted-foreground rounded border flex-shrink-0">{display.schemaLabel}</span>
                <ReplicatingBadge document={document} />
              </div>

              {display.subtitle && display.subtitle !== display.title && (<p className="text-xs text-muted-foreground mb-2 truncate" title={display.subtitle}>{display.subtitle}</p>)}

              {display.preview && (<p className="text-sm text-muted-foreground mb-3 line-clamp-2 break-all overflow-hidden">{display.preview}</p>)}

              <div className="flex items-center gap-4 text-xs text-muted-foreground overflow-hidden">
                <div className="flex items-center gap-1 flex-shrink-0"><span className="font-medium">ID:</span><span className="font-mono truncate max-w-[60px]" title={`ID: ${document.id}`}>{document.id}</span></div>
                {primaryChecksum && (<div className="flex items-center gap-1 flex-shrink-0"><Hash className="h-3 w-3" /><span className="font-mono" title={`${primaryChecksum.algo} checksum`}>{primaryChecksum.hash}</span></div>)}
                <div className="flex items-center gap-1 flex-shrink-0"><Calendar className="h-3 w-3" /><span title={`Created: ${formatDate(document.createdAt)}`}>{formatDate(document.createdAt)}</span></div>
              </div>
            </div>
          </>}
          <RowActionsButton documentId={document.id} onOpenActions={onOpenActions} className="-mr-1 -mt-1 p-2" />
        </div>
      </div>
      <ObjectPropertiesModal document={document} isOpen={showDetailModal} onClose={() => setShowDetailModal(false)} workspaceId={workspaceId} />
    </>
  )
}

function isImageDocument(document: Document): boolean {
  // Drawings carry their rendered PNG preview exactly like an image file.
  return (document.schema === 'data/schema/file' || document.schema === 'data/schema/drawing')
    && String(document.metadata?.contentType || '').startsWith('image/')
}

function isVideoDocument(document: Document): boolean {
  return document.schema === 'data/schema/file'
    && String(document.metadata?.contentType || '').startsWith('video/')
}

// PDFs get a server-rendered first-page thumbnail through the same endpoint
// as images (webp, cached content-addressed server-side).
function isPdfDocument(document: Document): boolean {
  return document.schema === 'data/schema/file'
    && String(document.metadata?.contentType || '') === 'application/pdf'
}

// First-frame preview for video tiles: a bare <video preload="metadata"> —
// the browser fetches only the header + first frame over the existing
// range-capable content endpoint (media-ticket auth via useDocumentStreamSrc).
// Used when the server cannot generate a cached video poster.
function TileVideoPreview({ workspaceId, documentId, fallback }: { workspaceId: string; documentId: number; fallback: React.ReactNode }) {
  const { src, error } = useDocumentStreamSrc(workspaceId, documentId)
  const [failed, setFailed] = useState(false)
  if (error || failed) return <>{fallback}</>
  if (!src) return <div className="aspect-video w-full animate-pulse bg-muted/60" />
  return (
    <div className="relative h-full w-full">
      <video src={src} preload="metadata" muted playsInline onError={() => setFailed(true)} className="block h-full w-full object-cover" />
      <span className="pointer-events-none absolute bottom-2 right-2 rounded-sm bg-scrim p-1 text-scrim-foreground">
        <Play className="h-3.5 w-3.5" />
      </span>
    </div>
  )
}

// Reuse the share-aware, offline-cached content route, but only load tiles
// entering the viewport. Large files keep their icon instead of downloading
// megabytes merely to fill a small preview.
function TileTextPreview({ document, workspaceId, markdown }: { document: Document; workspaceId: string; markdown: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const element = ref.current
    if (!element) return
    if (typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect() }
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const { text, loading, error } = useDocumentBlobUrl(workspaceId, document.id, {
    mode: 'text', enabled: visible, maxTextLength: 8_000,
  })
  return <div ref={ref} className="relative h-48 w-full overflow-hidden bg-card text-card-foreground">
    {text != null && !error ? (
      <div className="pointer-events-none p-3 pt-7 text-xs leading-relaxed" aria-hidden="true">
        {text.length === 0 ? <span className="text-muted-foreground">Empty file</span> : markdown
          ? <MarkdownView content={text} preview className="text-xs [&_pre]:whitespace-pre-wrap [&_pre]:break-words [&_table]:table-fixed [&_table]:w-full" />
          : <pre className="whitespace-pre-wrap break-words font-mono">{text}</pre>}
        <div className="absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-card to-transparent" />
      </div>
    ) : <div className="flex h-full items-center justify-center">
      <DocumentIcon document={document} size={10} chip />
      {visible && loading && <span className="sr-only">Loading text preview</span>}
    </div>}
  </div>
}

// Tile view cell — a prominent picture/thumbnail tile (image docs) or a large
// icon tile (everything else). Mirrors DocumentRow's click/selection/right-click
// behavior. Sized for a responsive auto-fill grid, so it reads on mobile too.
function DocumentTile({ document, isSelected, workspaceId, onSelect, onOpenToSide, onRightClick, onOpenActions, onDragStart }: DocumentRowProps) {
  const [previewRatio, setPreviewRatio] = useState<number | null>(null)
  const dimensions = (document.metadata as { dimensions?: { width?: number; height?: number } } | undefined)?.dimensions
  const ratio = previewRatio ?? (dimensions?.width && dimensions?.height ? Math.max(0.2, Math.min(5, dimensions.width / dimensions.height)) : 1)
  const reader = useSideView()
  const reading = reader.alwaysOn && reader.entry?.workspaceId === workspaceId && reader.entry?.document.id === document.id
  const longPressMenu = useLongPressContextMenu()
  const [showDetailModal, setShowDetailModal] = useState(false)
  const isImage = isImageDocument(document)
  const isVideo = isVideoDocument(document)
  // Images, PDF first pages and video posters share the thumbnail cache.
  const hasThumb = isImage || isPdfDocument(document) || isVideo
  const display = getDocumentDisplayInfo(document)
  // Notes, tabs/URLs, emails, todos: the content IS the picture — render a
  // text tile (title + clamped body, or just title + status subtitle) instead
  // of a giant icon. Text files use a fetched, bounded preview below.
  const fileKind = classifyMime(String(document.metadata?.contentType || ''), document.metadata?.filename || getLocationFilename(document))
  const isTextFile = document.schema === 'data/schema/file' && (fileKind === 'markdown' || fileKind === 'text')
    && (document.metadata?.size ?? document.data?.size ?? 0) <= 1_048_576
  const isTextTile = !hasThumb && document.schema !== 'data/schema/file' && !!(display.preview || display.subtitle)
  const { replicating } = useMirrorSaveState(document)
  // 768px render keeps the larger (300px column, retina) photo tiles crisp.
  const { blobUrl, loading } = useDocumentThumbnail(workspaceId ?? '', document.id, 768, { enabled: hasThumb, blobFallback: isImage, version: document.checksumArray?.[0] ?? null })

  const handleClick = (e: React.MouseEvent) => {
    const isCtrlClick = e.ctrlKey || e.metaKey
    if (e.shiftKey && onSelect) { e.preventDefault(); window.getSelection()?.removeAllRanges(); onSelect(document.id, true, isCtrlClick, true); return }
    if (onSelect) onSelect(document.id, isCtrlClick ? !isSelected : true, isCtrlClick)
    if (!isCtrlClick) setShowDetailModal(true)
  }
  const handleRightClick = (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); if (onSelect && !isSelected) onSelect(document.id, true, false); onRightClick?.(e, document.id) }

  return (
    <>
      <div
        tabIndex={0}
        data-document-id={document.id}
        style={{ flexGrow: ratio, flexBasis: `${ratio * 220}px`, '--tile-ratio': ratio } as React.CSSProperties}
        data-reading={reading || undefined}
        aria-selected={!!isSelected}
        onKeyDown={(e) => rowKeyDown(e, () => setShowDetailModal(true), () => onSelect?.(document.id, !isSelected, true))}
        className={`document-tile data-[reading=true]:bg-accent data-[reading=true]:border-primary group relative mb-3 flex break-inside-avoid flex-col overflow-hidden rounded-(--card-radius) border transition cursor-pointer outline-none hover:shadow-elevation-2 focus-visible:ring-2 focus-visible:ring-ring ${replicating ? 'opacity-60' : ''} ${isSelected ? 'ring-2 ring-info border-info' : ''}`}
        onClick={handleClick}
        {...longPressMenu}
        onContextMenu={handleRightClick}
        draggable
        onDragStart={(e) => onDragStart?.(e, document.id)}
        title={display.title}
      >
        {/* Selection checkbox — always visible when selected, on hover otherwise */}
        <input
          type="checkbox"
          className={`absolute left-2 top-2 z-10 h-4 w-4 cursor-pointer accent-primary ${isSelected ? '' : 'reveal-on-hover'}`}
          checked={isSelected}
          onClick={e => { e.stopPropagation(); onSelect?.(document.id, e.currentTarget.checked, true, e.shiftKey) }}
          onChange={() => {}}
        />
        {/* Images, videos and text tiles take their natural height (masonry
            columns); icon tiles stay square. */}
        <div className={`document-tile-media relative w-full bg-muted/40 ${(hasThumb && blobUrl) || isTextTile || (isTextFile && workspaceId) || (isVideo && workspaceId) ? '' : 'aspect-square'}`}>
          {hasThumb && loading && <div className="absolute inset-0 animate-pulse bg-muted/60" />}
          {hasThumb && blobUrl ? (
            <img src={blobUrl} alt={display.title} loading="lazy" className="block h-auto w-full" onLoad={event => { const image = event.currentTarget; if (image.naturalHeight) setPreviewRatio(image.naturalWidth / image.naturalHeight) }} />
          ) : isVideo && workspaceId && !loading ? (
            <TileVideoPreview
              workspaceId={workspaceId}
              documentId={document.id}
              fallback={<div className="flex aspect-square w-full items-center justify-center"><DocumentIcon document={document} size={10} chip /></div>}
            />
          ) : isTextFile && workspaceId ? (
            <TileTextPreview key={`${workspaceId}:${document.id}:${document.checksumArray?.[0] ?? ''}`} document={document} workspaceId={workspaceId} markdown={fileKind === 'markdown'} />
          ) : isTextTile ? (
            <div className="flex min-h-28 w-full flex-col gap-1.5 overflow-hidden bg-card p-3 pt-7 text-left">
              <div className="flex items-center gap-1.5">
                <DocumentIcon document={document} />
                <span className="min-w-0 truncate text-[10px] uppercase tracking-wide text-muted-foreground">{display.schemaLabel}</span>
                <ExternalDocumentLink document={document} />
              </div>
              <div className="line-clamp-2 text-sm font-semibold leading-snug">{display.title}</div>
              {display.subtitle && display.subtitle !== display.title && (
                <div className="truncate text-[11px] text-info">{display.subtitle}</div>
              )}
              {/* The "CSS magic": -webkit-line-clamp — up to 8 body lines,
                  then an ellipsis; shorter notes make shorter tiles. */}
              <p className="line-clamp-[8] text-xs leading-relaxed text-muted-foreground">{display.preview}</p>
            </div>
          ) : (
            <div className="flex h-full w-full items-center justify-center">
              <DocumentIcon document={document} size={10} chip />
            </div>
          )}
          {isVideo && blobUrl && <Play className="pointer-events-none absolute bottom-2 right-2 h-5 w-5 rounded bg-scrim text-scrim-foreground" />}
          <div className="absolute right-2 top-2 flex gap-1 reveal-on-hover">
            {onOpenToSide && (
              <button
                onClick={(e) => { e.stopPropagation(); onOpenToSide(document) }}
                className="rounded-sm bg-scrim p-1 text-scrim-foreground"
                title="Open to the side"
              >
                <PanelRight className="h-3.5 w-3.5" />
              </button>
            )}
            {onOpenActions && (
              <button
                onClick={(e) => { e.stopPropagation(); onOpenActions(e.currentTarget, document.id) }}
                className="rounded-sm bg-scrim p-1 text-scrim-foreground"
                title="Actions"
                aria-label="Document actions"
                aria-haspopup="menu"
              >
                <MoreVertical className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
        {/* Text tiles carry their title inside the tile body already. */}
        {!isTextTile && (
          <div className="flex items-center gap-1.5 border-t bg-card px-2 py-1.5">
            <span className="truncate text-xs font-medium" title={display.title}>{display.title}</span>
            <ExternalDocumentLink document={document} />
          </div>
        )}
      </div>
      <ObjectPropertiesModal document={document} isOpen={showDetailModal} onClose={() => setShowDetailModal(false)} workspaceId={workspaceId} />
    </>
  )
}

// Shared drop handling for folder entries: the same `application/json`
// document payload the tree accepts, pasted into the folder. Like a file
// manager, a plain drop copies (links) and a Shift drop moves.
function useFolderDrop(folder: FolderEntry, onPasteDocuments?: DocumentListProps['onPasteDocuments'], contextPath?: string, treeName?: string, workspaceId?: string) {
  const [over, setOver] = useState(false)
  const hasDocPayload = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('application/json')
  const onDragOver = (e: React.DragEvent) => {
    if (!onPasteDocuments || !hasDocPayload(e)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = e.shiftKey ? 'move' : 'copy'
    if (!over) setOver(true)
  }
  const onDragLeave = () => setOver(false)
  const onDrop = async (e: React.DragEvent) => {
    setOver(false)
    if (!onPasteDocuments || !hasDocPayload(e)) return
    e.preventDefault()
    e.stopPropagation()
    const move = e.shiftKey
    let payload: DocumentDragPayload | null = null
    try { payload = JSON.parse(e.dataTransfer.getData('application/json')) } catch { payload = null }
    if (payload?.type !== 'document' || !Array.isArray(payload.documentIds) || payload.documentIds.length === 0) return
    if (isSameDocumentFolder(payload, workspaceId, treeName, folder.path)) return
    try {
      await onPasteDocuments(folder.path, payload.documentIds, { move, sourcePath: payload.sourcePath ?? contextPath, sourceTreeName: payload.sourceTreeName ?? treeName })
    } catch { /* toast raised by the caller */ }
  }
  return { over, onDragOver, onDragLeave, onDrop }
}

// Right-click on a folder: its own menu (the caller owns it), never the
// empty-area / document menus around it. ".." has no menu.
type FolderMenuHandler = (path: string, event: React.MouseEvent) => void
function openFolderMenu(e: React.MouseEvent, folder: FolderEntry, onMenu?: FolderMenuHandler) {
  e.stopPropagation()
  if (folder.isParent || !onMenu) return
  e.preventDefault()
  onMenu(folder.path, e)
}

function FolderIcon({ folder, className = 'h-4 w-4' }: { folder: FolderEntry; className?: string }) {
  if (folder.isParent) return <CornerLeftUp className={`${className} text-muted-foreground`} />
  const style = folder.color ? { color: folder.color } : undefined
  return <Folder className={`${className} ${folder.color ? '' : 'text-warning'}`} style={style} />
}

const folderTitle = (folder: FolderEntry) => folder.isParent ? 'Parent folder' : (folder.label && folder.label !== folder.name ? `${folder.label} (${folder.name})` : folder.name)

// Card + tile views: a wrapped strip of folder chips above the documents.
function FolderChip({ folder, onOpen, onMenu, onPasteDocuments, contextPath, treeName, workspaceId }: { folder: FolderEntry; onOpen?: (path: string) => void; onMenu?: FolderMenuHandler; onPasteDocuments?: DocumentListProps['onPasteDocuments']; contextPath: string; treeName?: string; workspaceId?: string }) {
  const drop = useFolderDrop(folder, onPasteDocuments, contextPath, treeName, workspaceId)
  return (
    <button
      type="button"
      title={folderTitle(folder)}
      data-drop-folder={folder.path}
      onClick={() => onOpen?.(folder.path)}
      onContextMenu={(e) => openFolderMenu(e, folder, onMenu)}
      onDragOver={drop.onDragOver}
      onDragLeave={drop.onDragLeave}
      onDrop={drop.onDrop}
      className={`folder-surface group flex min-w-0 max-w-full items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm transition-colors hover:bg-accent ${drop.over ? 'ring-2 ring-info border-info bg-accent' : ''} ${folder.isParent ? 'text-muted-foreground' : ''}`}
    >
      <span className="relative shrink-0">
        <FolderIcon folder={folder} className="h-4 w-4 group-hover:hidden" />
        {folder.isParent ? <CornerLeftUp className="hidden h-4 w-4 group-hover:block" /> : <FolderOpen className="hidden h-4 w-4 group-hover:block" style={folder.color ? { color: folder.color } : undefined} />}
      </span>
      <span className="truncate">{folder.isParent ? '..' : (folder.label || folder.name)}</span>
      {!folder.isParent && !!folder.childCount && (
        <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{folder.childCount}</span>
      )}
    </button>
  )
}

// Tile view: folders as proper tiles in a responsive grid, so they read at the
// same weight as the photo/text tiles below them instead of as small chips.
function FolderTile({ folder, onOpen, onMenu, onPasteDocuments, contextPath, treeName, workspaceId }: { folder: FolderEntry; onOpen?: (path: string) => void; onMenu?: FolderMenuHandler; onPasteDocuments?: DocumentListProps['onPasteDocuments']; contextPath: string; treeName?: string; workspaceId?: string }) {
  const drop = useFolderDrop(folder, onPasteDocuments, contextPath, treeName, workspaceId)
  const iconStyle = folder.color ? { color: folder.color } : undefined
  return (
    <button
      type="button"
      title={folderTitle(folder)}
      data-drop-folder={folder.path}
      onClick={() => onOpen?.(folder.path)}
      onContextMenu={(e) => openFolderMenu(e, folder, onMenu)}
      onDragOver={drop.onDragOver}
      onDragLeave={drop.onDragLeave}
      onDrop={drop.onDrop}
      className={`folder-surface group flex min-w-0 flex-col items-center gap-1.5 rounded-(--card-radius) border px-2 py-3 text-sm transition hover:bg-accent hover:shadow-elevation-2 ${drop.over ? 'ring-2 ring-info border-info bg-accent' : ''} ${folder.isParent ? 'text-muted-foreground' : ''}`}
    >
      <span className="relative flex h-14 w-14 items-center justify-center">
        {folder.isParent ? (
          <CornerLeftUp className="h-10 w-10" strokeWidth={1.5} />
        ) : (
          <>
            <Folder className={`h-14 w-14 group-hover:hidden ${folder.color ? '' : 'text-warning'}`} strokeWidth={1.25} fill="currentColor" fillOpacity={0.18} style={iconStyle} />
            <FolderOpen className={`hidden h-14 w-14 group-hover:block ${folder.color ? '' : 'text-warning'}`} strokeWidth={1.25} fill="currentColor" fillOpacity={0.18} style={iconStyle} />
          </>
        )}
      </span>
      <span className="w-full truncate text-center font-medium">{folder.isParent ? '..' : (folder.label || folder.name)}</span>
      {!folder.isParent && !!folder.childCount && (
        <span className="text-[11px] tabular-nums text-muted-foreground">{folder.childCount} subfolder{folder.childCount === 1 ? '' : 's'}</span>
      )}
    </button>
  )
}

function FolderTileGrid({ folders, onOpen, onMenu, onPasteDocuments, contextPath, treeName, workspaceId }: { folders: FolderEntry[]; onOpen?: (path: string) => void; onMenu?: FolderMenuHandler; onPasteDocuments?: DocumentListProps['onPasteDocuments']; contextPath: string; treeName?: string; workspaceId?: string }) {
  if (folders.length === 0) return null
  return (
    <div className="mb-4 grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-3 pr-2">
      {folders.map((folder) => (
        <FolderTile key={folder.path} folder={folder} onOpen={onOpen} onMenu={onMenu} onPasteDocuments={onPasteDocuments} contextPath={contextPath} treeName={treeName} workspaceId={workspaceId} />
      ))}
    </div>
  )
}

function FolderStrip({ folders, onOpen, onMenu, onPasteDocuments, contextPath, treeName, workspaceId }: { folders: FolderEntry[]; onOpen?: (path: string) => void; onMenu?: FolderMenuHandler; onPasteDocuments?: DocumentListProps['onPasteDocuments']; contextPath: string; treeName?: string; workspaceId?: string }) {
  if (folders.length === 0) return null
  return (
    <div className="mb-3 flex flex-wrap gap-2 pr-2">
      {folders.map((folder) => (
        <FolderChip key={folder.path} folder={folder} onOpen={onOpen} onMenu={onMenu} onPasteDocuments={onPasteDocuments} contextPath={contextPath} treeName={treeName} workspaceId={workspaceId} />
      ))}
    </div>
  )
}

// Table view: folders as leading rows, Explorer style. The cells line up with
// the document columns (checkbox / type / title / schema / id / checksum /
// created / actions) so the eye reads one list.
function FolderTableRow({ folder, onOpen, onMenu, onPasteDocuments, contextPath, treeName, workspaceId }: { folder: FolderEntry; onOpen?: (path: string) => void; onMenu?: FolderMenuHandler; onPasteDocuments?: DocumentListProps['onPasteDocuments']; contextPath: string; treeName?: string; workspaceId?: string }) {
  const drop = useFolderDrop(folder, onPasteDocuments, contextPath, treeName, workspaceId)
  return (
    <TableRow
      data-selection-ignore=""
      className={`cursor-pointer ${drop.over ? 'bg-accent ring-1 ring-inset ring-info' : ''} ${folder.isParent ? 'text-muted-foreground' : ''}`}
      data-drop-folder={folder.path}
      onClick={() => onOpen?.(folder.path)}
      onContextMenu={(e) => openFolderMenu(e, folder, onMenu)}
      onDragOver={drop.onDragOver}
      onDragLeave={drop.onDragLeave}
      onDrop={drop.onDrop}
      title={folderTitle(folder)}
    >
      <TableCell className="w-10" />
      <TableCell className="w-12"><FolderIcon folder={folder} /></TableCell>
      <TableCell className="w-full max-w-0 @min-[42rem]/files:w-auto @min-[42rem]/files:max-w-none">
        <span className="block truncate font-medium">{folder.isParent ? '..' : (folder.label || folder.name)}</span>
      </TableCell>
      <TableCell className="hidden @min-[42rem]/files:table-cell text-xs text-muted-foreground">{folder.isParent ? '' : 'Folder'}</TableCell>
      <TableCell className="hidden @min-[60rem]/files:table-cell" />
      <TableCell className="hidden @min-[60rem]/files:table-cell" />
      <TableCell className="hidden @min-[32rem]/files:table-cell text-xs text-muted-foreground">{!folder.isParent && !!folder.childCount ? `${folder.childCount} subfolder${folder.childCount === 1 ? '' : 's'}` : ''}</TableCell>
      <TableCell className="w-12 @min-[42rem]/files:w-auto" />
    </TableRow>
  )
}

function useGroupingPreference(key: string) {
  const [enabled, setEnabled] = useState(() => {
    try { return localStorage.getItem(key) !== 'off' } catch { return true }
  })
  const toggle = () => {
    setEnabled(!enabled)
    try { localStorage.setItem(key, enabled ? 'off' : 'on') } catch { /* ignore */ }
  }
  return [enabled, toggle] as const
}

function DocumentGroupHeader({ label, count, collapsed, allSelected, someSelected, onToggle, onSelectAll }: {
  label: string
  count: number
  collapsed: boolean
  allSelected: boolean
  someSelected: boolean
  onToggle: () => void
  onSelectAll: (selected: boolean) => void
}) {
  return (
    <div className="sticky top-0 z-10 -mx-1 mb-2 flex items-center gap-2 bg-background/95 px-1 py-1.5 backdrop-blur-sm">
      <input
        type="checkbox"
        className={`h-3.5 w-3.5 cursor-pointer accent-primary ${allSelected || someSelected ? '' : 'reveal-on-hover'}`}
        checked={allSelected}
        ref={(el) => { if (el) el.indeterminate = someSelected && !allSelected }}
        onChange={(e) => onSelectAll(e.target.checked)}
        title={`Select everything in "${label}"`}
        onClick={(e) => e.stopPropagation()}
      />
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={!collapsed}
        className="flex min-w-0 items-center gap-1.5 text-left text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronRight className={`h-3.5 w-3.5 shrink-0 transition-transform ${collapsed ? '' : 'rotate-90'}`} />
        <span className="truncate text-xs font-semibold uppercase tracking-wide">{label}</span>
        <span className="shrink-0 text-xs font-normal tabular-nums opacity-70">{count}</span>
      </button>
      <div className="h-px flex-1 bg-border" />
    </div>
  )
}

export function DocumentList({ readingPane = false, externalSearchQuery, toolbarActions, documents, isLoading, contextPath, treeName, workspaceId, totalCount, onRemoveDocument, onDeleteDocument, onDestroyDocument, onRemoveDocuments, onDeleteDocuments, onDestroyDocuments, onCopyDocuments, onCutDocuments, onPasteDocuments, onImportDocuments, splitControls, onSelectionChange, pastedDocumentIds, viewMode = 'card', allowViewToggle = false, activeContextUrl, currentContextUrl, currentPage = 1, pageSize = 50, onPageChange, onPageSizeChange, onPurgeDocuments, disablePurgeDocuments = false, backendSearchQueries = [], onBackendSearch, onRemoveBackendQuery, serverSort, onServerSortChange, scope = 'path', onScopeChange, canSaveChanges = false, isSavingChanges = false, onSaveChanges, linkTree, folderActions, folders, onOpenFolder }: DocumentListProps) {
  const contentWindow = useContentWindow()
  const tileStyle = useTileStyle()
  // View switcher (table/tile/card). Only active when allowViewToggle; the
  // chosen view is remembered in localStorage. Widgets that hardcode viewMode
  // leave the toggle off and pin their view.
  const [storedView, setStoredView] = useState<'card' | 'table' | 'tile'>(() => {
    if (!allowViewToggle) return viewMode
    try {
      const saved = localStorage.getItem('doclist:view')
      if (saved === 'card' || saved === 'table' || saved === 'tile') return saved
    } catch { /* ignore */ }
    return viewMode
  })
  const view = allowViewToggle ? contentWindow?.documentLayout ?? storedView : viewMode
  const changeView = useCallback((v: 'card' | 'table' | 'tile') => {
    contentWindow?.selectDocumentLayout(v)
    setStoredView(v)
    try { localStorage.setItem('doclist:view', v) } catch { /* ignore */ }
  }, [contentWindow])
  const [groupDates, toggleGroupDates] = useGroupingPreference('doclist:groupdates')
  const [groupTypes, toggleGroupTypes] = useGroupingPreference('doclist:grouptypes')
  // Collapsed bands are per-session and keyed by band, not by folder: "I don't
  // care about last year" holds while you walk the tree.
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set())
  const toggleGroup = useCallback((key: string) => {
    setCollapsedGroups(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key); else next.add(key)
      return next
    })
  }, [])
  const [selectedDocuments, setSelectedDocuments] = useState<Set<number>>(new Set())
  // One menu for every way of asking for actions: right-click, long-press,
  // Shift+F10 / Menu key, a row's "⋯" and the toolbar's "Actions". `ids`
  // null = the folder itself (empty-area menu).
  const [menu, setMenu] = useState<{ anchor: ActionAnchor; ids: number[] | null } | null>(null)
  const [linkPanelIds, setLinkPanelIds] = useState<number[] | null>(null)
  // "Relate to existing…" opens the same picker on its relations tab only.
  const [linkPanelRelations, setLinkPanelRelations] = useState(false)
  // "Send to": the accounts are asked for when a document menu opens.
  const [sendAccounts, setSendAccounts] = useState<{ workspaceId: string; accounts: MessageAccount[] } | null>(null)
  const [sendTo, setSendTo] = useState<{ account: MessageAccount; files: Array<{ documentId: number; name: string }> } | null>(null)
  const menuHasDocuments = Boolean(menu?.ids)
  useEffect(() => {
    if (!workspaceId || !menuHasDocuments) return
    let cancelled = false
    sendingAccounts(workspaceId)
      .then(accounts => { if (!cancelled) setSendAccounts({ workspaceId, accounts }) })
      .catch(() => { /* no accounts to offer (a public share, or offline) */ })
    return () => { cancelled = true }
  }, [workspaceId, menuHasDocuments])
  // Pin / Unpin: the workspace's document pins, asked for when a document
  // menu opens (a public share has none to offer).
  const [documentPins, setDocumentPins] = useState<{ workspaceId: string; pins: Map<number, string> } | null>(null)
  useEffect(() => {
    if (!workspaceId || !menuHasDocuments) return
    let cancelled = false
    listWorkspacePins(workspaceId)
      .then(pins => {
        if (cancelled) return
        setDocumentPins({ workspaceId, pins: new Map(pins.filter(isDocumentPin).map(pin => [pin.document, pin.id])) })
      })
      .catch(() => { /* not signed in to this workspace */ })
    return () => { cancelled = true }
  }, [workspaceId, menuHasDocuments])
  // "Add related document…": opens the add panel with the selection as the
  // relation targets of whatever gets created (see toolbox add/RelationFields).
  // Optional provider: the list also renders on public shares without a shell.
  const toolbox = useToolboxOptional()
  const canAddRelated = Boolean(toolbox && workspaceId)
  const addRelated = useCallback((ids: number[], modal = false) => {
    if (!toolbox || !workspaceId) return
    const picked = ids.map(id => documents.find(d => d.id === id)).filter((d): d is Document => !!d)
    if (picked.length === 0) return
    toolbox.openAddRelated({ workspaceName: workspaceId, documents: picked }, modal)
  }, [toolbox, workspaceId, documents])
  const [relationSaving, setRelationSaving] = useState(false)
  // Copy to / Move to / Delete from backend — the backend twin of the link panel.
  const [backendPanel, setBackendPanel] = useState<{ ids: number[]; mode: BackendTransferMode } | null>(null)
  const [backendSaving, setBackendSaving] = useState(false)
  const [backendProgress, setBackendProgress] = useState<{ completed: number; total: number } | null>(null)
  const [backendStopping, setBackendStopping] = useState(false)
  const backendStop = useRef(false)
  const backendRunning = useRef(false)
  const backendFolder = treeName === 'backends' && scope === 'path' ? splitBackendsPath(contextPath) : null
  useEffect(() => () => { backendStop.current = true }, [])
  const [pickDocsOpen, setPickDocsOpen] = useState(false)
  const [copyWorkspaceIds, setCopyWorkspaceIds] = useState<number[] | null>(null)
  const [downloadLinks, setDownloadLinks] = useState<{ links: LinkToDownload[]; skipped: number } | null>(null)
  const [copyWorkspaceModal, setCopyWorkspaceModal] = useState(false)
  const [bulkEditIds, setBulkEditIds] = useState<number[] | null>(null)
  const bulkEditAllowed = usePublicShareCode() == null && !!workspaceId
  const [ruleDocument, setRuleDocument] = useState<Document | null>(null)
  const [detailModal, setDetailModal] = useState<{ document: Document; edit?: boolean } | null>(null)
  const canLink = Boolean(linkTree && onPasteDocuments)
  // Backend actions need a workspace to address; the picker is otherwise
  // identical in every view that lists documents.
  const canUseBackends = Boolean(workspaceId)
  const { showSuccessToast, showErrorToast } = useToastHelpers()
  const { showProgress } = useToast()
  const sideView = useSideView()
  const openToSide = workspaceId ? (doc: Document) => sideView.open(doc, workspaceId) : undefined
  // "Remove from folder" is path-scoped: in whole-workspace scope the listed docs
  // may not live in selectedPath, so removing there is a silent no-op. Suppress it.
  const isWorkspaceScope = scope === 'workspace'
  const removeDocument = isWorkspaceScope ? undefined : onRemoveDocument
  const removeDocuments = isWorkspaceScope ? undefined : onRemoveDocuments

  const [showExportModal, setShowExportModal] = useState(false)
  const [showImportModal, setShowImportModal] = useState(false)
  // File-manager mode: a workspace folder in view (not a widget, search scope
  // or context list). Enables New folder / Upload files on the area menu.
  const isBackendsTree = treeName === 'backends'
  const fileManager = Boolean(workspaceId && treeName && onOpenFolder && scope === 'path')
  const treeOps = useTreeOperations({ workspaceId: fileManager ? workspaceId : undefined, treeName })
  const createCanvas = useCreateCanvas()
  const canCreateFolder = fileManager && (!isBackendsTree || backendFolderTarget(contextPath) !== null)
  // Inside a storage backend (mail accounts take messages, not files); the
  // upload itself checks the backend is writable.
  const canUploadFiles = fileManager && (isBackendsTree ? Boolean(splitBackendsPath(contextPath)) && !contextPath.startsWith('/imap/') : Boolean(onImportDocuments))
  const pickUploadFiles = () => {
    const input = window.document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.onchange = () => enqueueUpload(Array.from(input.files ?? []), { mode: 'workspace', workspaceName: workspaceId!, path: contextPath, treeName: treeName!, treeType: treeTypeForName(treeName) })
    input.click()
  }
  const createFolder = async () => {
    const name = prompt('New folder name:')?.trim()
    if (!name) return
    try {
      if (/[\\/]/.test(name) || name === '.' || name === '..') throw new Error('Enter a folder name without slashes')
      if (isBackendsTree) await treeOps.onCreateBackendFolder?.(contextPath, name)
      else await treeOps.onInsertPath(`${contextPath === '/' ? '' : contextPath}/${name}`)
    } catch (error) {
      showErrorToast(error instanceof Error ? error.message : 'Failed to create the folder')
    }
  }
  // The input is a buffer for the NEXT query to add to the stack (not a mirror of
  // a single active query) — submitting appends a chip and clears it. It also
  // drives the local fuse filter over the loaded page while you type.
  const [localSearchQuery, setSearchQuery] = useState('')
  const searchQuery = externalSearchQuery ?? localSearchQuery
  const [viewOptionsOpen, setViewOptionsOpen] = useState(false)
  const externalSearch = externalSearchQuery !== undefined
  const [isDragOver, setIsDragOver] = useState(false)
  const hasServerSearch = backendSearchQueries.length > 0
  const searchInputRef = useRef<HTMLInputElement>(null)
  // Clear both the filter state and the uncontrolled input's DOM value. The
  // search box is uncontrolled (see the input) so programmatic clears must
  // reset the element directly.
  const resetSearchInput = useCallback(() => {
    setSearchQuery('')
    if (searchInputRef.current) searchInputRef.current.value = ''
  }, [])

  // Autofocus the search box on the primary browsing surface (not in side
  // panes / canvas widgets, which would fight for focus). Desktop only —
  // on mobile it would pop the on-screen keyboard on every navigation and
  // cover the document list. onFocus still handles the keyboard-occlusion
  // scroll when the user taps it on mobile.
  useEffect(() => {
    if (!allowViewToggle) return
    if (window.matchMedia('(max-width: 767px)').matches) return
    const el = searchInputRef.current
    if (!el) return
    // Never steal focus: after a tree click the user's next keystroke
    // (Ctrl+V into the selected folder) belongs to the tree, not the search box.
    const t = setTimeout(() => {
      const active = window.document.activeElement
      if (active && active !== window.document.body) return
      el.focus()
    }, 60)
    return () => clearTimeout(t)
  }, [allowViewToggle])

  // IDs belong to a workspace and tree scope, not merely a folder spelling.
  const documentScope = JSON.stringify([workspaceId, treeName, contextPath])
  const [prevDocumentScope, setPrevDocumentScope] = useState(documentScope)
  if (documentScope !== prevDocumentScope) {
    setPrevDocumentScope(documentScope)
    setSelectedDocuments(new Set())
    setBackendPanel(null)
    setLinkPanelIds(null)
    setMenu(null)
  }

  // Collection widgets can track the current selection.
  useEffect(() => {
    onSelectionChange?.(Array.from(selectedDocuments))
  }, [selectedDocuments, onSelectionChange])

  const submitBackendSearch = useCallback(() => {
    if (!onBackendSearch) return
    const q = searchQuery.trim()
    if (!q) return
    onBackendSearch(q)   // parent appends to the stack
    resetSearchInput()   // clear buffer for the next refinement
  }, [onBackendSearch, searchQuery, resetSearchInput])

  const clearAllSearch = useCallback(() => {
    resetSearchInput()
    if (onRemoveBackendQuery && backendSearchQueries.length > 0) onRemoveBackendQuery(-1) // clear all
  }, [onRemoveBackendQuery, backendSearchQueries.length, resetSearchInput])
  // Names the zip a multi-document drag or download produces: the folder shown.
  const archiveName = (scope === 'path' && contextPath.split('/').filter(Boolean).pop()) || 'canvas-documents'

  // A drag out of the browser downloads with the media-ticket cookie, which
  // has to exist before the drag starts.
  const ticketDocumentId = documents[0]?.id
  useEffect(() => {
    if (!workspaceId || ticketDocumentId == null) return
    return keepContentTicket(workspaceId, ticketDocumentId)
  }, [workspaceId, ticketDocumentId])

  const downloadLocally = useCallback(async (ids: number[]) => {
    if (!workspaceId) return
    // The folder picker must open inside the click, so the progress toast
    // starts with the first file rather than before the picker.
    const toast: { progress: ReturnType<typeof showProgress> | null } = { progress: null }
    const progress = () => (toast.progress ??= showProgress({ title: 'Downloading…' }))
    try {
      if (!canSaveToFolder()) {
        await downloadDocuments(workspaceId, ids, archiveName)
        return
      }
      const result = await saveDocumentsToFolder(workspaceId, ids, (done, total) => {
        progress().update({ title: 'Downloading…', description: `${done} / ${total} document(s)` })
      })
      if (!result) return
      const description = `${result.saved} file(s) saved to "${result.folder}"`
      if (result.failed.length === 0) { progress().done({ title: 'Saved to folder', description }); return }
      const titles = new Map(documents.map(doc => [doc.id, getDocumentDisplayInfo(doc).title]))
      const failures = result.failed.slice(0, 5).map(f => `${titles.get(f.documentId) || `#${f.documentId}`}: ${f.error}`).join('; ')
      progress().fail({ title: `${result.failed.length} document(s) not saved`, description: `${description}. ${failures}${result.failed.length > 5 ? '; …' : ''}`, variant: 'destructive' })
    } catch (error) {
      progress().fail({ title: 'Download failed', description: error instanceof Error ? error.message : String(error), variant: 'destructive' })
    }
  }, [workspaceId, documents, archiveName, showProgress])

      // Handle drag start for selected documents
  const handleMultiDragStart = useCallback((e: React.DragEvent, documentId: number) => {
    // Always ensure the dragged document is included
    let draggedIds: number[];

    if (selectedDocuments.has(documentId) && selectedDocuments.size > 1) {
      // Document is part of a multi-selection, drag all selected documents
      draggedIds = Array.from(selectedDocuments);
    } else {
      // Single document drag - either it's the only selected one or not selected at all
      draggedIds = [documentId];
      // Update selection to show this document is being dragged
      setSelectedDocuments(new Set([documentId]));
    }

    const dragData = {
      type: 'document',
      documentIds: draggedIds,
      sourcePath: scope === 'path' ? contextPath : undefined,
      sourceTreeName: treeName,
      sourceWorkspaceId: workspaceId,
    };

    e.dataTransfer.setData('application/json', JSON.stringify(dragData));
    e.dataTransfer.effectAllowed = 'copyMove';

    // Dropped outside the browser, the same drag saves the documents as files.
    if (workspaceId) {
      const dragged = documents.filter(d => draggedIds.includes(d.id));
      setDragOutData(e.dataTransfer, workspaceId, dragged, archiveName);
    }

    // Add visual feedback for dragging
    e.dataTransfer.setDragImage(e.currentTarget as Element, 0, 0);
  }, [selectedDocuments, contextPath, treeName, workspaceId, scope, documents, archiveName])

  const handleDrop = useCallback(async (event: React.DragEvent) => {
    if (!onPasteDocuments) return
    const raw = event.dataTransfer.getData('application/json')
    if (!raw) return
    let dragData: DocumentDragPayload | null = null
    try { dragData = JSON.parse(raw) } catch { return }
    if (dragData?.type !== 'document' || !Array.isArray(dragData.documentIds) || dragData.documentIds.length === 0) return
    event.preventDefault()
    event.stopPropagation()
    setIsDragOver(false)
    if (isSameDocumentFolder(dragData, workspaceId, treeName, contextPath)) return
    await onPasteDocuments(contextPath, dragData.documentIds, {
      move: event.shiftKey,
      sourcePath: dragData.sourcePath,
      sourceTreeName: dragData.sourceTreeName,
    })
    setSelectedDocuments(new Set())
  }, [contextPath, treeName, workspaceId, onPasteDocuments])

  const handleDragOver = useCallback((event: React.DragEvent) => {
    if (!onPasteDocuments) return
    if (!Array.from(event.dataTransfer.types).includes('application/json')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = event.shiftKey ? 'move' : 'copy'
    setIsDragOver(true)
  }, [onPasteDocuments])

  const handleDragLeave = useCallback((event: React.DragEvent) => {
    if (!(event.currentTarget as Node).contains(event.relatedTarget as Node)) setIsDragOver(false)
  }, [])

  // Search document text and URLs; schema/type belongs to the explicit filters.
  const fuseOptions = useMemo(() => ({
    keys: [
      { name: 'data.title', weight: 0.4 },
      { name: 'data.name', weight: 0.4 },
      { name: 'locations.url', weight: 0.4 },
      { name: 'data.url', weight: 0.3 },
      { name: 'data.content', weight: 0.2 },
      { name: 'data.description', weight: 0.2 }
    ],
    threshold: 0.4,
    location: 0,
    distance: 100,
    minMatchCharLength: 1,
    includeScore: true,
    includeMatches: true,
    ignoreLocation: true
  }), [])

  // Create Fuse instance
  const fuse = useMemo(() => {
    if (documents.length === 0) return null
    return new Fuse(documents, fuseOptions)
  }, [documents, fuseOptions])

  // Filter documents based on search query. Defer the query so the expensive
  // fuse pass (+ list re-render) lags behind keystrokes instead of running
  // synchronously on each one — keeps the input snappy on slow devices.
  const deferredQuery = useDeferredValue(searchQuery)
  const filteredDocuments = useMemo(() => {
    if (!deferredQuery.trim()) return documents
    const { text, ids, invalid } = parseDocumentIdQuery(deferredQuery)
    if (invalid) return []
    const matches = text && fuse ? fuse.search(text).map(result => result.item) : documents
    return ids.length ? matches.filter(document => ids.every(id => document.id === id)) : matches
  }, [documents, deferredQuery, fuse])

  // Folders are not searched: a typed query narrows to documents only.
  const visibleFolders = useMemo<FolderEntry[]>(() => {
    if (!folders || folders.length === 0 || deferredQuery.trim()) return []
    const direction = serverSort?.order === 'desc' ? -1 : 1
    return [...folders].sort((a, b) => Number(Boolean(b.isParent)) - Number(Boolean(a.isParent))
      || (a.label || a.name).localeCompare(b.label || b.name, undefined, { numeric: true, sensitivity: 'base' }) * direction)
  }, [folders, deferredQuery, serverSort?.order])
  // Folder right-click menu — directory-type trees of a workspace only.
  const [folderMenu, setFolderMenu] = useState<{ x: number; y: number; path: string } | null>(null)
  const onFolderMenu = useMemo<FolderMenuHandler | undefined>(() => (
    workspaceId && treeName && onOpenFolder
      ? (path, e) => setFolderMenu({ x: e.clientX, y: e.clientY, path })
      : undefined
  ), [workspaceId, treeName, onOpenFolder])
  const parentFolder = folderActions && visibleFolders[0]?.isParent ? visibleFolders[0] : null
  const listedFolders = parentFolder ? visibleFolders.slice(1) : visibleFolders
  const folderStripProps = { folders: listedFolders, onOpen: onOpenFolder, onMenu: onFolderMenu, onPasteDocuments, contextPath, treeName, workspaceId }

  // Column sort for the table view
  const sortAccessors = useMemo(() => ({
    title: (d: Document) => getDocumentDisplayInfo(d).title?.toLowerCase() ?? '',
    schema: (d: Document) => getDocumentDisplayInfo(d).schemaLabel ?? '',
    type: documentType,
    id: (d: Document) => d.id,
    created: (d: Document) => Date.parse(d.createdAt) || 0,
  }), [])
  const { sorted: sortedDocuments, sort, toggleSort } = useSortableData(filteredDocuments, sortAccessors)

  const sortBy = serverSort?.sortBy
  const groupBy = sortBy === 'alphabetical' ? null : sortBy === 'type' ? 'type' : 'date'
  const groupingEnabled = groupBy === 'type' ? groupTypes : groupDates
  const GroupIcon = groupBy === 'type' ? Tags : CalendarDays
  const groups = useMemo(() => {
    if (!groupBy || !groupingEnabled || view === 'table') return []
    if (groupBy === 'type') return groupByDocumentType(filteredDocuments)
    return groupByDate(filteredDocuments, doc => documentTimelineDate(doc, sortBy), serverSort?.order)
  }, [filteredDocuments, groupBy, groupingEnabled, view, sortBy, serverSort?.order])
  const showGroups = groups.length > 1

  // Band header checkbox: additive, like ctrl-clicking every tile in the band.
  const selectGroup = useCallback((ids: number[], selected: boolean) => {
    setSelectedDocuments(prev => {
      const next = new Set(prev)
      for (const id of ids) { if (selected) next.add(id); else next.delete(id) }
      return next
    })
  }, [])

  const visibleSelectionOrder = useMemo(() => (
    view === 'table' ? sortedDocuments
      : showGroups ? groups.filter(group => !collapsedGroups.has(group.key)).flatMap(group => group.items)
        : filteredDocuments
  ).map(document => document.id), [view, sortedDocuments, showGroups, groups, collapsedGroups, filteredDocuments])
  const selectionAnchor = useRef<{ scope: string; id: number } | null>(null)
  const selectionScope = JSON.stringify([workspaceId, contextPath, treeName, currentPage])
  const handleRectangleSelection = useCallback((ids: Set<number>) => {
    selectionAnchor.current = null
    setSelectedDocuments(previous => previous.size === ids.size && [...previous].every(id => ids.has(id)) ? previous : ids)
  }, [])
  const handleDocumentSelect = useCallback((documentId: number, isSelected: boolean, isCtrlClick: boolean, isShiftClick = false) => {
    const previousAnchor = selectionAnchor.current
    const anchor = previousAnchor?.scope === selectionScope && visibleSelectionOrder.includes(previousAnchor.id) ? previousAnchor.id : null
    if (!isShiftClick || anchor === null) selectionAnchor.current = { scope: selectionScope, id: documentId }
    setSelectedDocuments(prev => {
      if (isShiftClick) return selectDocumentRange(visibleSelectionOrder, anchor, documentId, prev, isCtrlClick)
      const next = isCtrlClick ? new Set(prev) : new Set<number>()
      if (isSelected) next.add(documentId)
      else next.delete(documentId)
      return next
    })
  }, [selectionScope, visibleSelectionOrder])

  // Acting on an unselected document acts on it alone (Explorer/Finder rule);
  // on a selected one, on the whole selection.
  const openDocumentMenu = useCallback((documentId: number, anchor: ActionAnchor) => {
    let targetIds: number[]
    if (selectedDocuments.has(documentId)) { targetIds = Array.from(selectedDocuments) } else { targetIds = [documentId]; setSelectedDocuments(new Set([documentId])) }
    setMenu({ anchor, ids: targetIds })
  }, [selectedDocuments])
  const handleOpenRowActions = useCallback((anchorEl: HTMLElement, documentId: number) => {
    openDocumentMenu(documentId, anchorFromElement(anchorEl))
  }, [openDocumentMenu])

  const handleDocumentRightClick = useCallback((event: React.MouseEvent, documentId: number) => {
    // Modals portal to <body> but React synthetic events still bubble through
    // the JSX tree — leave right-clicks inside any dialog to the browser.
    if ((event.target as HTMLElement).closest?.('[role="dialog"]')) return
    event.preventDefault()
    event.stopPropagation() // Prevent bubbling to empty area handler
    openDocumentMenu(documentId, menuAnchor(event))
  }, [openDocumentMenu])

  // Relations branch of the same card: every selected document gets the picked
  // edge to every picked target. Direction is an axis — 'in' flips which side
  // is the subject, it does not change the predicate.
  const handleRelationConfirm = useCallback(async (relation: LinkToRelation, documentIds: number[]) => {
    if (documentIds.length === 0 || relation.targetIds.length === 0) return
    setRelationSaving(true)
    try {
      for (const documentId of documentIds) {
        await createDocumentRelations(workspaceId!, documentId, relation.predicate, relation.targetIds, relation.direction)
      }
      const edges = documentIds.length * relation.targetIds.length
      showSuccessToast(`Created ${edges} relation${edges !== 1 ? 's' : ''}`)
      announceRelationsChanged()
      setLinkPanelIds(null)
    } catch (error) {
      showErrorToast(error instanceof Error ? error.message : 'Failed to create relations')
    } finally {
      setRelationSaving(false)
    }
  }, [workspaceId, showSuccessToast, showErrorToast])

  const handleLinkConfirm = useCallback(async (paths: string[], documentIds: number[], ctx?: LinkToTarget) => {
    if (!onPasteDocuments) return
    for (const path of paths) {
      // Link into the tree chosen in the LinkToCard, not the current view's
      // tree — otherwise linking out of a backends path targets the read-only
      // backends tree and fails.
      await onPasteDocuments(path, documentIds, {
        move: false,
        targetTreeName: ctx?.treeName,
        targetTreeType: ctx?.treeType,
      })
    }
    setSelectedDocuments(new Set())
  }, [onPasteDocuments])

  const handleBackendTransfer = useCallback(async (
    backends: string[],
    mode: BackendTransferMode,
    options: BackendTransferConfirmOptions,
  ) => {
    if (!workspaceId || !backendPanel || backendRunning.current) return
    backendRunning.current = true
    backendStop.current = false
    setBackendStopping(false)
    setBackendSaving(true)
    const progress = showProgress({ title: mode === 'delete' ? 'Deleting…' : mode === 'move' ? 'Moving…' : 'Copying…', description: `${backendPanel.ids.length} document(s) · ${backends.join(', ')}` })
    try {
      const request = (ids: number[]) => transferDocumentsToBackends(workspaceId, ids, {
        to: backends,
        mode,
        keepDocument: options.keepDocument,
        ...(mode === 'delete' && backendFolder ? { deleteFrom: { backend: backendFolder.backend, folder: backendFolder.rel } } : {}),
        folder: options.folder,
        filename: options.filename,
        onConflict: options.onConflict,
      })
      const result = mode === 'delete'
        ? await runBackendDeletionBatch(backendPanel.ids, request, {
          shouldStop: () => backendStop.current,
          onProgress: (completed, total) => {
            setBackendProgress({ completed, total })
            progress.update({ title: 'Deleting…', description: `${completed} / ${total} document(s) · ${backends.join(', ')}` })
          },
        })
        : { ...await request(backendPanel.ids), pending: [] as number[] }
      // A document already living on the target is a no-op, not a transfer —
      // counting it as done would make a repeat click look like work happened.
      const unchanged = result.successful.filter(s => s.transfers?.every(t => t.state === 'unchanged')).length
      const queued = result.successful.filter(s => s.transfers?.some(t => t.state === 'pending')).length
      const done = result.successful.length - unchanged - queued
      const failed = result.failed.length
      const verb = mode === 'delete' ? 'Deleted from' : mode === 'move' ? 'Moved to' : 'Copied to'
      const where = backends.join(', ')
      const notes = [
        unchanged ? `${unchanged} already there` : null,
        queued ? `${queued} queued for backend sync` : null,
        failed ? `${failed} skipped` : null,
        result.pending.length ? `${result.pending.length} not processed` : null,
      ].filter(Boolean).join(' · ')

      const description = `${verb} ${where}: ${done} document${done !== 1 ? 's' : ''}${notes ? ` · ${notes}` : ''}`
      if (failed > 0) {
        progress.fail({ title: 'Operation incomplete', description: `${description}. ${backendTransferFailureMessage(result.failed, new Map(documents.map(doc => [doc.id, getDocumentDisplayInfo(doc).title])))}`, variant: 'destructive' })
        console.warn('Backend transfer skipped documents:', result.failed)
      } else progress.done({ title: result.pending.length ? 'Operation stopped' : queued ? 'Transfer queued' : 'Operation complete', description })

      window.dispatchEvent(new CustomEvent('workspace:documents:refresh'))
      // Retain only failures for retry; never repeat a successful move.
      const failedIds = [...result.failed.map(failure => failure.id), ...result.pending]
      setBackendPanel(failedIds.length ? { ids: failedIds, mode } : null)
      setSelectedDocuments(new Set(failedIds))
    } catch (err) {
      progress.fail({ title: 'Operation failed', description: err instanceof Error ? err.message : String(err), variant: 'destructive' })
    } finally {
      backendRunning.current = false
      setBackendSaving(false)
      setBackendProgress(null)
    }
  }, [workspaceId, backendPanel, backendFolder, documents, showProgress])

  const handleSelectAll = useCallback(() => {
    if (selectedDocuments.size === filteredDocuments.length) {
      setSelectedDocuments(new Set())
    } else {
      setSelectedDocuments(new Set(filteredDocuments.map(doc => doc.id)))
    }
  }, [selectedDocuments.size, filteredDocuments])

  const copyText = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      // Insecure origins have no async clipboard API.
      const textArea = window.document.createElement('textarea')
      textArea.value = text
      window.document.body.appendChild(textArea)
      textArea.select()
      window.document.execCommand('copy')
      window.document.body.removeChild(textArea)
    }
  }, [])

  // Every document action, described once. The menu, the phone sheet, the
  // toolbar "Actions" button and the keyboard shortcuts all render this list.
  const documentActions = (ids: number[]): ActionItem[] => {
    if (ids.length === 0) return []
    const n = ids.length
    const count = n > 1 ? ` (${n})` : ''
    const single = n === 1 ? documents.find(d => d.id === ids[0]) : undefined
    const done = () => setSelectedDocuments(new Set())
    const hasFileData = ids.some(id => documents.find(doc => doc.id === id)?.locations?.some(location => location.status == null || location.status === 'available'))
    const items: ActionItem[] = []
    const add = (item: ActionItem | false | undefined | null | '') => { if (item) items.push(item) }

    if (single) {
      const tabUrl = single.schema === 'data/schema/tab' ? single.data.url : null
      add({ id: 'view', group: 'open', label: 'View details', icon: Eye, run: () => setDetailModal({ document: single }) })
      add(bulkEditAllowed && { id: 'edit', group: 'open', label: 'Edit', icon: Pencil, run: () => setDetailModal({ document: single, edit: true }) })
      add(bulkEditAllowed && single.schema === 'data/schema/file' && { id: 'rename', group: 'open', label: 'Rename…', icon: Pencil, run: () => setDetailModal({ document: single, edit: true }) })
      add(tabUrl && { id: 'open-url', group: 'open', label: 'Open URL', icon: ExternalLink, run: () => { window.open(tabUrl, '_blank', 'noopener,noreferrer') } })
      add(openToSide && { id: 'open-side', group: 'open', label: 'Open to the side', icon: PanelRight, run: () => openToSide(single) })
    }

    // Download to workspace: every selected link (tab, bookmark, any document
    // with an http(s) url/uri); the rest of the selection is left out.
    const links = ids.flatMap(id => {
      const doc = documents.find(d => d.id === id)
      const url = doc && doc.schema !== FILE_SCHEMA ? linkUrlOf(doc) : null
      return url ? [{ documentId: doc!.id, url }] : []
    })
    const actions: ActionItem[] = []
    if (bulkEditAllowed && workspaceId && links.length) actions.push({
      id: 'download-link', label: `Download to workspace…${links.length > 1 ? ` (${links.length})` : ''}`, icon: Download,
      run: () => setDownloadLinks({ links, skipped: n - links.length }),
    })
    if (bulkEditAllowed && single) actions.push({ id: 'create-rule', label: 'Create rule…', icon: Sparkles, run: () => setRuleDocument(single) })
    if (bulkEditAllowed) actions.push({ id: 'bulk-edit', label: `Bulk edit…${count}`, icon: Pencil, run: () => setBulkEditIds(ids) })
    add(actions.length > 0 && { id: 'actions', group: 'open', label: 'Actions', icon: Sparkles, children: actions })

    // Copy/cut keep the selection (Explorer/Finder): the user often acts on
    // the same set next, and the selection is the only visible clipboard cue.
    add(onCopyDocuments && { id: 'copy', group: 'clipboard', label: `Copy${count}`, icon: Copy, shortcut: 'Mod+C', run: () => onCopyDocuments(ids) })
    add(onCutDocuments && { id: 'cut', group: 'clipboard', label: `Cut${count}`, icon: Scissors, shortcut: 'Mod+X', run: () => onCutDocuments(ids) })
    add(single && { id: 'copy-id', group: 'clipboard', label: 'Copy ID', icon: Link, run: () => copyText(String(single.id)) })

    const pinIds = documentPins && documentPins.workspaceId === workspaceId ? documentPins.pins : null
    const pinId = single && pinIds ? pinIds.get(single.id) : undefined
    add(single && workspaceId && pinIds && {
      id: 'pin', group: 'organize', label: pinId ? 'Unpin' : 'Pin', icon: pinId ? PinOff : Pin,
      hint: pinId ? undefined : 'Show it in the workspace Pins tab',
      run: async () => {
        try {
          if (pinId) await unpinWorkspacePin(workspaceId, pinId)
          else await pinWorkspaceDocument(workspaceId, single.id)
        } catch (err) { alert(err instanceof Error ? err.message : String(err)) }
      },
    })
    add(canLink && { id: 'link-to', group: 'organize', label: `Link to…${count}`, icon: Link2, run: () => { setLinkPanelRelations(false); setLinkPanelIds(ids) } })
    add(canAddRelated && { id: 'relate-existing', group: 'organize', label: `Relate to existing…${count}`, icon: Share2, run: () => { setLinkPanelRelations(true); setLinkPanelIds(ids) } })
    add(canAddRelated && { id: 'add-related', group: 'organize', label: `Add related document…${count}`, icon: Plus, run: invocation => addRelated(ids, invocation?.shiftKey) })
    add(bulkEditAllowed && { id: 'copy-workspace', group: 'organize', label: 'Copy to workspace…', icon: Copy, run: invocation => { setCopyWorkspaceModal(!!invocation?.shiftKey); setCopyWorkspaceIds(ids) } })
    add(workspaceId && {
      id: 'download', group: 'organize', label: `Download locally…${count}`, icon: Download,
      hint: canSaveToFolder() ? 'Choose a destination folder' : n > 1 ? 'Download a ZIP using browser settings' : 'Use browser download settings',
      run: () => downloadLocally(ids),
    })
    // The export modal exports the current selection, which opening this menu
    // has already narrowed to `ids`.
    add({ id: 'export', group: 'organize', label: `Export…${count}`, icon: Download, run: () => setShowExportModal(true) })

    // Send to: files leave as attachments through an account that can send.
    const accounts = sendAccounts && sendAccounts.workspaceId === workspaceId ? sendAccounts.accounts : []
    const attachments = ids.flatMap(id => {
      const doc = documents.find(d => d.id === id)
      return doc?.schema === FILE_SCHEMA ? [{ documentId: doc.id, name: getLocationFilename(doc) || getDocumentDisplayInfo(doc).title }] : []
    })
    add(accounts.length > 0 && attachments.length === n && n <= MAX_SEND_FILES && {
      id: 'send-to', group: 'send', label: `Send to${count}`, icon: Send,
      children: accounts.map(account => {
        const oneFileOnly = account.driver === 'whatsapp' && n > 1
        return {
          id: `send-to:${account.driver}:${account.address}`,
          label: `${MESSAGE_DRIVER_LABELS[account.driver]} · via ${account.from || account.address}`,
          icon: account.driver === 'imap' ? Mail : MessageCircle,
          disabled: oneFileOnly,
          hint: oneFileOnly ? 'WhatsApp takes one file per message' : undefined,
          run: () => setSendTo({ account, files: attachments }),
        }
      }),
    })

    // Delete key = the safe, reversible one (unlink). Deleting from the index
    // has no confirmation upstream, so it gets no shortcut.
    add(treeName !== 'backends' && (removeDocument || removeDocuments) && {
      id: 'remove', group: 'remove', label: `Remove (unlink) from folder${count}`, icon: Move, shortcut: 'Delete',
      hint: 'Unlinks from this folder; the document stays in the index',
      run: () => { if (n === 1 && removeDocument) removeDocument(ids[0]); else removeDocuments?.(ids); done() },
    })

    // Backends — only for a selection that actually has file data on a
    // backend; JSON-only docs have no bytes to move.
    if (hasFileData && canUseBackends) {
      add({ id: 'backend-copy', group: 'backends', groupLabel: 'Backends', label: `Copy to backend…${count}`, icon: HardDrive, hint: 'Copy the file data to another storage backend (keeps the existing copies)', run: () => setBackendPanel({ ids, mode: 'copy' }) })
      add({ id: 'backend-move', group: 'backends', label: `Move to backend…${count}`, icon: ArrowRightLeft, hint: 'Move the file data to another storage backend (source released once the copy is durable)', run: () => setBackendPanel({ ids, mode: 'move' }) })
      add({ id: 'backend-delete', group: 'remove', label: `Delete from backend…${count}`, icon: Trash2, destructive: true, hint: 'Delete the file data from selected backends (copies elsewhere are kept)', run: () => setBackendPanel({ ids, mode: 'delete' }) })
    }
    add((onDeleteDocument || onDeleteDocuments) && {
      id: 'delete', group: 'remove', label: `Delete from index${count}`, icon: Trash2, destructive: true,
      hint: 'Removes the document from the index entirely; file data stays on its backend(s)',
      run: () => { if (n === 1 && onDeleteDocument) onDeleteDocument(ids[0]); else onDeleteDocuments?.(ids); done() },
    })
    add((onDestroyDocument || onDestroyDocuments) && {
      id: 'destroy', group: 'remove', label: `Delete from index and all backends${count}`, icon: Trash2, destructive: true,
      hint: 'Deletes the document from the index and its file data from all backends',
      run: () => { if (n === 1 && onDestroyDocument) onDestroyDocument(ids[0]); else onDestroyDocuments?.(ids); done() },
    })
    return items
  }

  // The folder itself: what right-clicking empty space (or "Actions" with
  // nothing selected) offers.
  const areaActions = (): ActionItem[] => {
    const items: ActionItem[] = []
    const add = (item: ActionItem | false | undefined | null | 0) => { if (item) items.push(item) }
    add(canCreateFolder && { id: 'new-folder', group: 'new', label: 'New folder…', icon: FolderPlus, run: createFolder })
    add(fileManager && !isBackendsTree && { id: 'new-canvas', group: 'new', label: 'New Canvas…', icon: LayoutDashboard, run: () => createCanvas(workspaceId!, contextPath, treeName!) })
    add(canUploadFiles && { id: 'upload', group: 'new', label: 'Upload files…', icon: Upload, hint: 'Uploads run in the background; you can keep browsing', run: pickUploadFiles })
    const pasteIds = pastedDocumentIds ?? []
    add(onPasteDocuments && pasteIds.length > 0 && {
      id: 'paste', group: 'clipboard', label: `Paste (${pasteIds.length})`, icon: Clipboard, shortcut: 'Mod+V',
      run: async () => {
        try { await onPasteDocuments(contextPath, pasteIds) } catch (error) { console.error('Failed to paste documents:', error) }
      },
    })
    add(filteredDocuments.length > 0 && {
      id: 'select-all', group: 'select', label: searchQuery ? `Select all matches (${filteredDocuments.length})` : 'Select all on this page', icon: CheckSquare, shortcut: 'Mod+A',
      run: () => setSelectedDocuments(new Set(filteredDocuments.map(doc => doc.id))),
    })
    add(selectedDocuments.size > 0 && { id: 'select-none', group: 'select', label: 'Clear selection', icon: Square, run: () => setSelectedDocuments(new Set()) })
    add(onPasteDocuments && !isBackendsTree && { id: 'add-existing', group: 'add', label: 'Add existing documents…', icon: FileSearch, hint: 'Browse and add existing documents to this folder', run: () => setPickDocsOpen(true) })
    add(onImportDocuments && { id: 'import', group: 'add', label: 'Import…', icon: FileJson, run: () => setShowImportModal(true) })
    add(documents.length > 0 && { id: 'export-all', group: 'add', label: 'Export all…', icon: Download, run: () => { setSelectedDocuments(new Set()); setShowExportModal(true) } })
    add(onPurgeDocuments && totalCount > 0 && {
      id: 'purge', group: 'purge', label: `Purge all (${totalCount})`, icon: Trash2, destructive: true,
      disabled: disablePurgeDocuments || Boolean(searchQuery),
      hint: searchQuery ? 'Purge is disabled while local search is active' : disablePurgeDocuments ? 'Purge requires loaded server results with no browser-only or live selection' : 'Delete all documents matching the current server-side filters across all pages',
      run: onPurgeDocuments,
    })
    return items
  }

  const showSort = Boolean(onServerSortChange && serverSort && workspaceId)
  const menuItems = menu ? (menu.ids ? documentActions(menu.ids) : areaActions()) : []
  const menuSingle = menu?.ids?.length === 1 ? documents.find(d => d.id === menu.ids![0]) : undefined
  const menuHeader = menuSingle ? (
    <div className="flex items-start gap-3">
      <DocumentIcon document={menuSingle} chip />
      <div className="min-w-0">
        <div className="truncate text-base font-semibold">{getDocumentDisplayInfo(menuSingle).title}</div>
        <div className="truncate text-xs text-muted-foreground">ID: {menuSingle.id} · {menuSingle.schema}</div>
      </div>
    </div>
  ) : (
    <div className="truncate text-base font-semibold">{menu?.ids ? `${menu.ids.length} documents` : 'This folder'}</div>
  )

  // "Actions" toolbar button: the selection's menu, or the folder's when
  // nothing is selected.
  const openToolbarMenu = (event: React.MouseEvent<HTMLElement>) => {
    setMenu({ anchor: anchorFromElement(event.currentTarget), ids: selectedDocuments.size > 0 ? Array.from(selectedDocuments) : null })
  }

  // Right-click on empty space: the folder's menu, and — like Explorer —
  // the selection is dropped, so nothing acts on documents you can't see.
  const handleEmptyAreaRightClick = (event: React.MouseEvent) => {
    // Right-clicks inside a portaled dialog bubble here via the React tree —
    // keep the browser's default menu (text copy etc.) there.
    if ((event.target as HTMLElement).closest?.('[role="dialog"]')) return
    event.preventDefault()
    event.stopPropagation()
    setSelectedDocuments(new Set())
    setMenu({ anchor: menuAnchor(event), ids: null })
  }

  const bindings = useSplitKeys()
  const [transferring, setTransferring] = useState(false)
  const splitIds = Array.from(selectedDocuments)
  const runSplitAction = async (action: SplitAction, ids: number[]) => {
    if (!splitControls || transferring || !ids.length) return
    if (action === 'view' || action === 'edit') {
      if (ids.length === 1) await documentActions(ids).find(item => item.id === action)?.run?.()
      return
    }
    const move = action === 'move'
    if (move ? !splitControls.canMove : !splitControls.canLink) return
    setTransferring(true)
    try {
      if (await splitControls.transfer(ids, move) && move) {
        setSelectedDocuments(current => current === selectedDocuments ? new Set() : current)
      }
    } finally { setTransferring(false) }
  }

  // Keyboard model for the whole list (scoped to it — focus must be inside,
  // so split panes never both react): Shift+F10 / Menu key opens the menu,
  // ↑/↓ walk the documents (Shift extends), Esc clears the selection, and
  // every action's shortcut fires against the selection.
  const handleListKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const checkbox = event.target instanceof HTMLInputElement && event.target.type === 'checkbox'
    if (event.defaultPrevented || (!checkbox && isTextInteraction(event.target))) return
    const row = (event.target as HTMLElement).closest?.<HTMLElement>('[data-document-id]') ?? null
    const action = splitControls && matchSplitKey(event.nativeEvent)
    if (action) {
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) void runSplitAction(action, !splitIds.length && row ? [Number(row.dataset.documentId)] : splitIds)
      return
    }
    if (checkbox) return
    if (isMenuKey(event)) {
      event.preventDefault()
      if (row) openDocumentMenu(Number(row.dataset.documentId), anchorFromElement(row, 'inside'))
      else setMenu({ anchor: anchorFromElement(event.target as Element, 'inside'), ids: selectedDocuments.size > 0 ? Array.from(selectedDocuments) : null })
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-document-id]'))
      if (rows.length === 0) return
      const index = row ? rows.indexOf(row) : -1
      const next = rows[event.key === 'ArrowDown' ? Math.min(index + 1, rows.length - 1) : Math.max(index - 1, 0)]
      event.preventDefault()
      next.focus({ preventScroll: true })
      next.scrollIntoView({ block: 'nearest' })
      if (event.shiftKey) handleDocumentSelect(Number(next.dataset.documentId), true, false, true)
      return
    }
    if (event.key === 'Escape' && selectedDocuments.size > 0) {
      event.preventDefault()
      setSelectedDocuments(new Set())
      return
    }
    dispatchActionShortcut(event, [...documentActions(Array.from(selectedDocuments)), ...areaActions()])
  }

  const handleImport = useCallback(async (importedDocuments: Record<string, unknown>[]) => {
    if (!onImportDocuments) return false
    try {
      return await onImportDocuments(importedDocuments, contextPath)
    } catch (error) {
      console.error('Failed to import documents:', error)
      return false
    }
  }, [onImportDocuments, contextPath])

  // Wraps a view's item renderer in bands. With grouping off (or only
  // one band present) it renders the flat list it was given, so the tile and
  // card branches have a single code path either way.
  const renderBands = (renderItems: (docs: Document[]) => React.ReactNode): React.ReactNode => {
    if (!showGroups) return renderItems(filteredDocuments)
    return groups.map(group => {
      const collapsed = collapsedGroups.has(group.key)
      const ids = group.items.map(doc => doc.id)
      const selectedInGroup = ids.reduce((n, id) => n + (selectedDocuments.has(id) ? 1 : 0), 0)
      return (
        <section key={group.key} className="group mb-4">
          <DocumentGroupHeader
            label={group.label}
            count={group.items.length}
            collapsed={collapsed}
            allSelected={selectedInGroup === ids.length}
            someSelected={selectedInGroup > 0}
            onToggle={() => toggleGroup(group.key)}
            onSelectAll={(selected) => selectGroup(ids, selected)}
          />
          {!collapsed && renderItems(group.items)}
        </section>
      )
    })
  }

  // The order the user sees, for the image lightbox's previous / next.
  const orderedDocuments = view === 'table' ? sortedDocuments : filteredDocuments
  useEffect(() => { publishDocumentSequence(workspaceId, orderedDocuments) }, [workspaceId, orderedDocuments])

  if (isLoading) {
    return (
      <DocumentReadingLayout enabled={readingPane} workspaceId={workspaceId} scope={JSON.stringify([workspaceId, treeName, contextPath])} documents={[]} loading>
      <div className="flex-1 flex items-center justify-center">
        <div className="text-center space-y-2">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
          <p className="text-sm text-muted-foreground">Loading documents...</p>
        </div>
      </div>
      </DocumentReadingLayout>
    )
  }

  return (
    <DocumentReadingLayout enabled={readingPane} workspaceId={workspaceId} scope={JSON.stringify([workspaceId, treeName, contextPath])}
      documents={orderedDocuments} loading={false}>
    <div
      // Touching this list makes it the one viewers step through.
      onPointerDownCapture={() => publishDocumentSequence(workspaceId, orderedDocuments)}
      // tabIndex -1: clicking empty space focuses the list, so its shortcuts
      // (paste, select all, Shift+F10) work without first focusing a row.
      tabIndex={-1}
      onKeyDown={handleListKeyDown}
      className={`document-list-pane flex-1 flex flex-col min-h-0 min-w-0 p-4 max-md:p-2 overflow-y-auto rounded-(--card-radius) outline-none transition-colors ${isDragOver ? 'ring-2 ring-inset ring-primary bg-primary/5' : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="document-list-header border-b pb-3 mb-4 max-md:pb-2 max-md:mb-0 flex-shrink-0">
        {/* Two lines, label left / figures right at every width — stacking
            these in one column ate four lines of vertical space on phones. */}
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="font-semibold text-sm text-muted-foreground">Documents</h3>
            <p className="shrink-0 text-sm font-medium">
              {searchQuery
                ? `${filteredDocuments.length} of ${documents.length}`
                : `${totalCount.toLocaleString()} document${totalCount !== 1 ? 's' : ''}`}
            </p>
          </div>
          <div className="flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
            <p hidden={externalSearch} className="min-w-0 truncate">Context: <span className="font-mono">{contextPath}</span>{activeContextUrl && currentContextUrl && activeContextUrl !== currentContextUrl && (<span className="text-warning ml-2">(not yet active)</span>)}</p>
            <p className="shrink-0">
              {selectedDocuments.size > 0 && (
                <span className="text-info">{selectedDocuments.size} selected</span>
              )}
              {selectedDocuments.size > 0 && (searchQuery || totalCount > pageSize) && <span className={searchQuery ? "mx-1" : "document-range mx-1"}>·</span>}
              {searchQuery
                ? 'on this page'
                : totalCount > pageSize
                  ? <span className="document-range">Showing {Math.min((currentPage - 1) * pageSize + 1, totalCount)}–{Math.min(currentPage * pageSize, totalCount)}</span>
                  : null}
            </p>
          </div>
        </div>

        {/* Standalone lists keep their own search; workspace lists use the address bar. */}
        {!externalSearch && <div className="mt-3 space-y-2">
          {/* flex-wrap: on narrow screens the scope toggle stays on top and the
              search input wraps to its own full-width line (min-w forces the
              wrap) instead of being squeezed to a sliver. */}
          <div className="relative flex flex-wrap items-center gap-2">
            {!externalSearch && onScopeChange && (
              <div className="flex shrink-0 rounded-md border border-input overflow-hidden text-xs font-medium">
                <button
                  type="button"
                  onClick={() => onScopeChange('path')}
                  className={`px-2.5 py-2 transition-colors ${scope === 'path' ? 'bg-primary text-primary-foreground' : 'bg-background text-muted-foreground hover:text-foreground hover:bg-muted'}`}
                  title="List documents in the selected path"
                >
                  This path
                </button>
                <button
                  type="button"
                  onClick={() => onScopeChange('workspace')}
                  className={`px-2.5 py-2 border-l border-input transition-colors flex items-center gap-1 ${scope === 'workspace' ? 'bg-primary text-primary-foreground' : 'bg-background text-muted-foreground hover:text-foreground hover:bg-muted'}`}
                  title="List every document in the workspace (staging excluded)"
                >
                  <Globe className="h-3.5 w-3.5" />
                  Whole workspace
                </button>
              </div>
            )}
            {!externalSearch && <div className="relative flex-1 min-w-[12rem]">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                placeholder={onBackendSearch ? (hasServerSearch ? 'Refine: add another query (Enter)…' : 'Search documents (Enter for server search)…') : 'Search documents...'}
                title="Search text or an exact document ID, e.g. @id:101140. Press Enter to search the server."
                // UNCONTROLLED (no `value` prop): the DOM owns the text while
                // typing, so mobile IMEs (Gboard composes even latin text) aren't
                // fought by a controlled write-back — that both broke typing and
                // reversed characters. `searchQuery` state still mirrors it via
                // onChange for filtering; programmatic clears reset the DOM via
                // `resetSearchInput` (the ref).
                defaultValue=""
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={(e) => {
                  // Mobile: the keyboard covers the field (PWA standalone often
                  // doesn't auto-scroll it into view). Scroll it up once the
                  // keyboard has animated in.
                  const el = e.currentTarget
                  if (window.matchMedia('(max-width: 767px)').matches) {
                    setTimeout(() => el.scrollIntoView({ block: 'center', behavior: 'smooth' }), 250)
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && onBackendSearch) {
                    e.preventDefault()
                    submitBackendSearch()
                  }
                }}
                className="w-full pl-10 pr-9 py-2 border border-input rounded-md bg-background text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent"
              />
              {onBackendSearch && workspaceId && <RelationSearchSuggestions workspaceId={workspaceId} inputRef={searchInputRef} onChange={setSearchQuery} />}
              {(searchQuery || hasServerSearch) && (
                <button
                  onClick={clearAllSearch}
                  className="absolute right-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground hover:text-foreground"
                  title="Clear search"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>}
            {!externalSearch && onBackendSearch && searchQuery.trim() && !backendSearchQueries.includes(searchQuery.trim()) && (
              <Button
                size="sm"
                variant="default"
                onClick={submitBackendSearch}
                className="shrink-0"
                title={hasServerSearch ? 'Refine: narrow the current results by this query' : 'Run full-text search on the server'}
              >
                <Search className="h-3.5 w-3.5 mr-1" />
                {hasServerSearch ? 'Refine' : 'Search server'}
              </Button>
            )}

          </div>
          {!externalSearch && hasServerSearch && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-muted-foreground">Server search:</span>
              {backendSearchQueries.map((q, i) => (
                <span key={`${q}-${i}`} className="flex items-center gap-1">
                  {i > 0 && <span className="text-muted-foreground/70 font-medium uppercase text-[10px]">then</span>}
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded bg-muted text-foreground border">
                    <span className="font-mono">"{q}"</span>
                    {onRemoveBackendQuery && (
                      <button
                        onClick={() => onRemoveBackendQuery(i)}
                        className="text-muted-foreground hover:text-foreground"
                        title="Remove this query"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </span>
                </span>
              ))}
              {onRemoveBackendQuery && backendSearchQueries.length > 1 && (
                <button
                  onClick={() => onRemoveBackendQuery(-1)}
                  className="ml-1 text-muted-foreground hover:text-foreground underline"
                  title="Clear all queries"
                >
                  clear all
                </button>
              )}
            </div>
          )}
        </div>}

        <div className="document-toolbar mt-3 max-md:mt-1">
          <div className="document-toolbar-row" data-view-open={viewOptionsOpen}>
            {(allowViewToggle || showSort || (onPageChange && totalCount > 0)) && (
              <Button variant="outline" size="sm" className="document-view-toggle touch-target" aria-expanded={viewOptionsOpen}
                onClick={() => setViewOptionsOpen(open => !open)}>
                View <ChevronDown className={viewOptionsOpen ? 'rotate-180' : ''} />
              </Button>
            )}
            <div className="document-toolbar-controls">
              <div className="flex shrink-0 items-center gap-2" role="group" aria-label="Document layout">
                {allowViewToggle && (
                  <div className="flex shrink-0 items-center rounded-md border p-0.5 touch-target">
                    {([
                      ['table', TableIcon, 'Table view'],
                      ['tile', LayoutGrid, 'Tile view'],
                      ['card', LayoutList, 'Card view'],
                    ] as const).map(([mode, Icon, label]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => changeView(mode)}
                        title={label}
                        aria-pressed={view === mode}
                        className={`rounded-sm p-1.5 transition-colors focus-ring ${view === mode ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent/50'}`}
                      >
                        <Icon className="h-4 w-4" />
                      </button>
                    ))}
                  </div>
                )}
                {/* Grouping on/off. Only offered for the two views that carry
                    them — the table has its own column sorting and stays flat. */}
                {allowViewToggle && view !== 'table' && groupBy && (
                  <button
                    type="button"
                    onClick={groupBy === 'type' ? toggleGroupTypes : toggleGroupDates}
                    title={groupingEnabled ? `Grouping by ${groupBy} — click for a flat list` : `Group by ${groupBy}`}
                    aria-pressed={groupingEnabled}
                    className={`touch-target shrink-0 rounded-md border p-1.5 transition-colors focus-ring ${groupingEnabled ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent/50'}`}
                  >
                    <GroupIcon className="h-4 w-4" />
                  </button>
                )}
              </div>
              {onPageChange && totalCount > 0 && (
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="document-toolbar-label">Show:</span>
                  <select
                    value={pageSize}
                    onChange={(e) => onPageSizeChange?.(Number(e.target.value))}
                    className="h-control-sm rounded-(--input-radius) border-(length:--input-border-width) border-input bg-background px-2 text-sm focus-ring"
                    aria-label="Documents per page"
                  >
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                    <option value={200}>200</option>
                  </select>
                  <span className="document-toolbar-label">per page</span>
                </div>
              )}
            </div>
            <div className="document-toolbar-secondary">
              {showSort && (
                <div className="document-toolbar-sort flex min-w-0 items-center gap-1.5">
                  <span className="document-toolbar-label">Sort</span>
                  <TimelineSortControl workspaceId={workspaceId!} value={serverSort!} onChange={onServerSortChange!} />
                </div>
              )}
              <div className="document-toolbar-actions">
                {/* Actions row. Everything lives in the shared action menu (right-click,
                    long-press, Shift+F10, a row's ⋯); this button opens the same menu
                    for the selection — or the folder when nothing is selected — so
                    nothing depends on knowing to right-click. Paste stays visible:
                    pending clipboard state is easy to forget. */}
                {(documents.length > 0 || onImportDocuments || onPasteDocuments) && (
                  <div className="contents">
                    <Button variant="outline" size="sm" onClick={openToolbarMenu} aria-haspopup="menu" aria-label={selectedDocuments.size > 0 ? `Actions (${selectedDocuments.size} selected)` : 'Actions'} className="document-toolbar-action-button flex items-center gap-1.5 touch-target" title={`Actions (${formatShortcut('Shift+F10')} or right-click)`}>
                      <MoreHorizontal className="h-4 w-4" />
                      <span className="document-toolbar-action-label">Actions{selectedDocuments.size > 0 ? ` (${selectedDocuments.size} selected)` : ''}</span>
                    </Button>
                    {selectedDocuments.size > 0 && (
                      <Button variant="ghost" size="sm" onClick={() => setSelectedDocuments(new Set())} aria-label="Clear selection" className="document-toolbar-action-button touch-target" title="Clear selection (Esc)">
                        <X className="h-3.5 w-3.5" /><span className="document-toolbar-action-label">Clear</span>
                      </Button>
                    )}
                    {pastedDocumentIds && pastedDocumentIds.length > 0 && onPasteDocuments && (
                      <Button variant="outline" size="sm" onClick={() => onPasteDocuments(contextPath, pastedDocumentIds)} className="flex items-center gap-1.5" title={`Paste into this folder (${formatShortcut('Mod+V')})`}>
                        <Clipboard className="h-4 w-4" />
                        Paste ({pastedDocumentIds.length})
                      </Button>
                    )}
                  </div>
                )}
                {canSaveChanges && onSaveChanges && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={onSaveChanges}
                    disabled={isSavingChanges}
                    className="w-control-sm shrink-0 px-0 touch-target"
                    aria-label={isSavingChanges ? 'Saving filters' : 'Save current query and filters'}
                    title="Save current query and filters"
                  >
                    <Save className="h-3.5 w-3.5" />
                  </Button>
                )}
                {toolbarActions}
              </div>
            </div>
          </div>
        </div>

        {onPageChange && totalCount > pageSize && (
          <div className="document-pagination mt-3 max-md:mt-2 max-md:pt-2 flex min-w-0 flex-wrap items-center justify-end gap-2 border-t pt-3 max-sm:gap-0.5">
            {/* Redundant with "Page N of M" beside the arrows, so it is the
                first thing to go when space is tight. */}
            <span className="text-sm text-muted-foreground max-md:hidden">
              Showing {Math.min((currentPage - 1) * pageSize + 1, totalCount)} - {Math.min(currentPage * pageSize, totalCount)} of {totalCount}
            </span>

            <div className="flex items-center gap-1 max-sm:gap-0.5">
              <Button
                variant="outline"
                size="sm"
                aria-label="First page"
                onClick={() => onPageChange(1)}
                disabled={currentPage === 1}
                className="p-1 touch-target"
              >
                <ChevronsLeft className="h-4 w-4" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                aria-label="Previous page"
                onClick={() => onPageChange(currentPage - 1)}
                disabled={currentPage === 1}
                className="p-1 touch-target"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>

              <span className="whitespace-nowrap px-3 py-1 text-sm font-medium max-sm:px-1 max-sm:text-xs">
                <span className="max-sm:sr-only">Page </span>{currentPage}<span className="max-sm:hidden"> of </span><span className="sm:hidden">/</span>{Math.ceil(totalCount / pageSize)}
              </span>

              <Button
                variant="outline"
                size="sm"
                aria-label="Next page"
                onClick={() => onPageChange(currentPage + 1)}
                disabled={currentPage >= Math.ceil(totalCount / pageSize)}
                className="p-1 touch-target"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                aria-label="Last page"
                onClick={() => onPageChange(Math.ceil(totalCount / pageSize))}
                disabled={currentPage >= Math.ceil(totalCount / pageSize)}
                className="p-1 touch-target"
              >
                <ChevronsRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </div>

      {folderActions && <div role="group" aria-label="Folder actions" className="mb-2 flex shrink-0 flex-wrap items-center gap-1">
        {parentFolder && <FolderChip folder={parentFolder} {...folderStripProps} />}
        {folderActions}
      </div>}
      <DocumentSelectionArea scope={JSON.stringify([selectionScope, view, visibleSelectionOrder])}
        selected={selectedDocuments} onSelectionChange={handleRectangleSelection} onContextMenu={handleEmptyAreaRightClick}>
      {filteredDocuments.length === 0 && !listedFolders.length ? (
        <div className="min-h-full flex items-center justify-center">
          <div className="text-center space-y-2">
            <File className="h-12 w-12 text-muted-foreground/50 mx-auto" />
            <p className="text-sm text-muted-foreground">
              {searchQuery ? 'No documents match your search' : folderActions ? 'No documents in this folder' : 'No documents found in this context'}
            </p>
            <p className="text-xs text-muted-foreground">
              {searchQuery ? (
                <>Search: <span className="font-mono">"{searchQuery}"</span></>
              ) : (
                <>Path: <span className="font-mono">{contextPath}</span></>
              )}
            </p>
            {!externalSearch && searchQuery && (
              <button
                onClick={resetSearchInput}
                className="text-xs text-primary hover:text-primary/80 underline mt-1"
              >
                Clear search
              </button>
            )}
            {!searchQuery && pastedDocumentIds && pastedDocumentIds.length > 0 && (
              <p className="text-xs text-muted-foreground">Right-click or press {formatShortcut('Mod+V')} to paste {pastedDocumentIds.length} document(s)</p>
            )}
          </div>
        </div>
      ) : view === 'tile' ? (
        <div>
          {/* Each band owns its tile layout so media cannot flow into
              a neighbouring group. */}
          <FolderTileGrid {...folderStripProps} />
          {filteredDocuments.length === 0 && (
            <p className="py-6 text-center text-xs text-muted-foreground">No documents in this folder</p>
          )}
          {renderBands((docs) => (
            <div className="document-tiles pr-2" data-tile-style={tileStyle}>
              {docs.map((document) => (
                <DocumentTile key={document.id} document={document} isSelected={selectedDocuments.has(document.id)} workspaceId={workspaceId} onSelect={handleDocumentSelect} onOpenToSide={openToSide} onRightClick={handleDocumentRightClick} onOpenActions={handleOpenRowActions} onDragStart={handleMultiDragStart} />
              ))}
            </div>
          ))}
        </div>
      ) : view === 'table' ? (
        <div className="@container/files">
          <Table className="@max-[42rem]/files:[&_:is(td,th)]:px-2">
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <input
                    type="checkbox"
                    className="h-4 w-4 cursor-pointer accent-primary align-middle"
                    checked={filteredDocuments.length > 0 && selectedDocuments.size === filteredDocuments.length}
                    ref={(el) => { if (el) el.indeterminate = selectedDocuments.size > 0 && selectedDocuments.size < filteredDocuments.length }}
                    onChange={handleSelectAll}
                    title="Select all on this page"
                  />
                </TableHead>
                {/* In narrow panes the header labels for the two icon-only columns are
                    screen-reader-only: "Type" and "Actions" are each wider than
                    the column they head, and that width comes straight out of
                    the title. */}
                <SortableTableHead label={<span className="@max-[42rem]/files:sr-only">Type</span>} sortKey="type" sort={sort} onSort={toggleSort} className="w-12" />
                <SortableTableHead label="Title" sortKey="title" sort={sort} onSort={toggleSort} className="w-full max-w-0 @min-[42rem]/files:w-auto @min-[42rem]/files:max-w-none" />
                <SortableTableHead label="Schema" sortKey="schema" sort={sort} onSort={toggleSort} className="hidden @min-[42rem]/files:table-cell" />
                <SortableTableHead label="ID" sortKey="id" sort={sort} onSort={toggleSort} className="hidden @min-[60rem]/files:table-cell" />
                <TableHead className="hidden @min-[60rem]/files:table-cell">Checksum</TableHead>
                <SortableTableHead label="Created" sortKey="created" sort={sort} onSort={toggleSort} className="hidden @min-[32rem]/files:table-cell" />
                <TableHead className="w-12 @min-[42rem]/files:w-auto"><span className="@max-[42rem]/files:sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {listedFolders.map((folder) => (
                <FolderTableRow key={folder.path} folder={folder} onOpen={onOpenFolder} onMenu={onFolderMenu} onPasteDocuments={onPasteDocuments} contextPath={contextPath} treeName={treeName} workspaceId={workspaceId} />
              ))}
              {sortedDocuments.map((document) => (
                <DocumentTableRow key={document.id} document={document} isSelected={selectedDocuments.has(document.id)} workspaceId={workspaceId} onSelect={handleDocumentSelect} onOpenToSide={openToSide} onRightClick={handleDocumentRightClick} onOpenActions={handleOpenRowActions} onDragStart={handleMultiDragStart} />
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <div>
          <FolderStrip {...folderStripProps} />
          {filteredDocuments.length === 0 && (
            <p className="py-6 text-center text-xs text-muted-foreground">No documents in this folder</p>
          )}
          {renderBands((docs) => (
            <div className="space-y-3 pr-2">
              {docs.map((document) => (
                <div key={document.id}>
                  <DocumentRow document={document} isSelected={selectedDocuments.has(document.id)} workspaceId={workspaceId} onSelect={handleDocumentSelect} onOpenToSide={openToSide} onRightClick={handleDocumentRightClick} onOpenActions={handleOpenRowActions} onDragStart={handleMultiDragStart} />
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      </DocumentSelectionArea>
      {splitControls && (
        <div role="group" aria-label="Split view actions" className="mt-2 flex shrink-0 flex-wrap items-center gap-1 border-t pt-2 text-xs">
          {splitOrder.map(action => {
            const transfer = action === 'link' || action === 'move'
            if ((action === 'edit' && !bulkEditAllowed) || (action === 'move' && !splitControls.canMove) || (action === 'link' && !splitControls.canLink)) return null
            const label = splitActions[action]
            const key = bindings[action]
            return <button key={action} type="button" aria-keyshortcuts={key || undefined}
              disabled={transferring || (transfer ? !splitIds.length : splitIds.length !== 1)}
              title={transfer ? label + ' to ' + splitControls.destination : label + ' selected document'}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 font-medium hover:bg-accent disabled:opacity-45 enabled:cursor-pointer"
              onClick={() => void runSplitAction(action, splitIds)}>
              {key && <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">{key}</kbd>}
              {label}{transfer && (splitControls.direction === 'left' ? ' ←' : ' →')}
            </button>
          })}
        </div>
      )}
      {sendTo && workspaceId && (
        <MessageComposerDialog
          key={`${sendTo.account.driver}:${sendTo.account.address}:${sendTo.files.map(file => file.documentId).join(',')}`}
          workspaceId={workspaceId}
          initialAccount={{ driver: sendTo.account.driver, address: sendTo.account.address }}
          files={sendTo.files}
          onClose={() => setSendTo(null)}
        />
      )}
      {menu && (
        <ActionMenuHost
          anchor={menu.anchor}
          items={menuItems}
          onClose={() => setMenu(null)}
          label={menu.ids ? 'Document actions' : 'Folder actions'}
          header={menuHeader}
        />
      )}

      <ExportModal
        isOpen={showExportModal}
        onClose={() => setShowExportModal(false)}
        documents={documents}
        selectedDocuments={selectedDocuments}
      />

      <ImportModal
        isOpen={showImportModal}
        onClose={() => setShowImportModal(false)}
        onImport={handleImport}
      />

      {downloadLinks && workspaceId && <DownloadLinkDialog workspaceId={workspaceId} links={downloadLinks.links} skipped={downloadLinks.skipped} onClose={() => setDownloadLinks(null)} />}
      {copyWorkspaceIds && workspaceId && <CopyToWorkspacePanel modal={copyWorkspaceModal} workspaceId={workspaceId} ids={copyWorkspaceIds} onClose={() => setCopyWorkspaceIds(null)} />}

      {linkPanelIds && (linkTree || linkPanelRelations) && (
        <DocumentActionDialog label={linkPanelRelations ? 'Relate to' : 'Link to'} onClose={() => setLinkPanelIds(null)}>
          <LinkToCard
            sizeClassName="h-full w-full rounded-none border-0 bg-popover text-popover-foreground shadow-none"
            documentCount={linkPanelIds.length}
            fixedWorkspaceName={workspaceId}
            // Relations sit beside the two trees: "where does this belong" and
            // "what does this point at" are the same gesture for the user, and
            // the selection is already in hand here.
            tabs={linkPanelRelations ? ['relations'] : [...VIRTUAL_TREE_TABS, 'relations']}
            saving={relationSaving}
            relationExcludeIds={new Set(linkPanelIds)}
            onConfirm={(paths, ctx) => handleLinkConfirm(paths, linkPanelIds, ctx)}
            onConfirmRelation={(relation) => handleRelationConfirm(relation, linkPanelIds)}
            onClose={() => setLinkPanelIds(null)}
          />
        </DocumentActionDialog>
      )}

      {backendPanel && workspaceId && createPortal(
        <div className="fixed inset-0 z-picker flex items-center justify-center bg-scrim p-4 max-md:p-2">
          <BackendActionCard
            workspaceId={workspaceId}
            documentCount={backendPanel.ids.length}
            initialMode={backendPanel.mode}
            defaultFilename={backendPanel.ids.length === 1
              ? getLocationFilename(documents.find(d => d.id === backendPanel.ids[0]) ?? ({} as Document))
              : ''}
            saving={backendSaving}
            progress={backendProgress}
            stopping={backendStopping}
            onStop={() => { backendStop.current = true; setBackendStopping(true) }}
            deleteFrom={backendFolder ? { backend: backendFolder.backend, folder: backendFolder.rel } : undefined}
            onConfirm={handleBackendTransfer}
            onClose={() => { if (!backendSaving) setBackendPanel(null) }}
          />
        </div>,
        window.document.body,
      )}

      {pickDocsOpen && onPasteDocuments && createPortal(
        // Flat, no backdrop dim on desktop — docks to the right edge like
        // DocumentSideCard rather than a centered modal. On mobile it becomes
        // an M1/M2-style drawer over a scrim.
        <>
          <div className="fixed inset-0 z-picker-scrim bg-scrim animate-fade-in md:hidden" onClick={() => setPickDocsOpen(false)} aria-hidden />
          <div className="fixed inset-y-0 right-0 z-picker flex items-stretch py-2 pr-2 max-md:bottom-2 max-md:left-2 max-md:top-2 max-md:py-0 max-md:pr-0 max-md:animate-fade-in">
            <PickDocumentsCard
              sizeClassName="h-full w-[420px] max-w-full max-md:w-full max-md:shadow-elevation-5"
              fixedWorkspaceName={workspaceId}
              onConfirm={async (documentIds) => {
                await onPasteDocuments(contextPath, documentIds)
                setPickDocsOpen(false)
              }}
              onClose={() => setPickDocsOpen(false)}
            />
          </div>
        </>,
        window.document.body,
      )}

      {ruleDocument && workspaceId && <DocumentRuleDialog key={`${workspaceId}:${ruleDocument.id}`} workspaceId={workspaceId} document={ruleDocument} onClose={() => setRuleDocument(null)} />}

      {bulkEditIds && workspaceId && <BulkEditDialog workspaceId={workspaceId} documentIds={bulkEditIds} onClose={() => setBulkEditIds(null)} />}

      <ObjectPropertiesModal
        document={detailModal?.document ?? null}
        isOpen={!!detailModal}
        onClose={() => setDetailModal(null)}
        workspaceId={workspaceId}
        initialEdit={detailModal?.edit}
      />

      {folderMenu && workspaceId && treeName && onOpenFolder && (
        <FolderContextMenu
          x={folderMenu.x}
          y={folderMenu.y}
          workspaceName={workspaceId}
          treeName={treeName}
          path={folderMenu.path}
          onClose={() => setFolderMenu(null)}
          onOpen={onOpenFolder}
          onOpenToSide={(path) => window.dispatchEvent(new CustomEvent('workspace:open-to-side', {
            detail: { workspaceName: workspaceId, treeName, path },
          }))}
          pastedDocumentIds={pastedDocumentIds}
          onPasteDocuments={onPasteDocuments ? (path, ids) => onPasteDocuments(path, ids) : undefined}
        />
      )}
    </div>
    </DocumentReadingLayout>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function showDocumentImport(onImport: ImportModalProps['onImport']) {
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  const close = () => { root.unmount(); host.remove() }
  root.render(<ImportModal isOpen onClose={close} onImport={onImport} />)
}

// eslint-disable-next-line react-refresh/only-export-components
export function showDocumentExport(documents: Document[]) {
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  const close = () => { root.unmount(); host.remove() }
  root.render(<ExportModal isOpen onClose={close} documents={documents} selectedDocuments={new Set()} />)
}
