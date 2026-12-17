import { useContentWindow } from './content-window-context'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useAlwaysOnReader } from '@/lib/always-on-reader'
import { useReaderWidth } from '@/lib/reader-width'
import { useEscapeClose } from '@/hooks/useEscapeClose'
import { useIsMobile } from '@/hooks/use-mobile'
import { DocumentSideCard } from '@/components/shell/DocumentSideCard'
import { ReaderResizeHandle } from '@/components/shell/ReaderResizeHandle'
import { SideViewContext, useSideView, type SideViewContextValue } from '@/components/shell/use-side-view'
import type { Document } from '@/types/workspace'

interface Props {
  enabled?: boolean
  workspaceId?: string
  scope: string
  documents: Document[]
  loading: boolean
  children: ReactNode
}

export function DocumentReadingLayout(props: Props) {
  const contentWindow = useContentWindow()
  const alwaysOn = useAlwaysOnReader()
  const mobile = useIsMobile()
  const parent = useSideView()
  // Explicit document permalinks retain their URL-backed reader and tabs.
  if (!props.enabled || !props.workspaceId || (mobile && !contentWindow) || parent.location) return props.children
  return <ReadingLayout key={`${props.scope}:${alwaysOn}`} {...props} workspaceId={props.workspaceId} autoOpen={alwaysOn} initialCompact={contentWindow?.compact} />
}

function focusDrawer(pane: HTMLElement | null) {
  if (!pane) return
  const previous = pane.parentElement?.querySelector<HTMLElement>('[data-reading="true"]')
  pane.focus({ preventScroll: true })
  return () => {
    // React removes inert from the list during this same commit.
    queueMicrotask(() => {
      if (previous?.isConnected && previous.ownerDocument.activeElement === previous.ownerDocument.body) {
        previous.focus({ preventScroll: true })
      }
    })
  }
}

function ReadingLayout({ workspaceId, scope, documents, loading, children, autoOpen, initialCompact = false }: Props & { workspaceId: string; autoOpen: boolean; initialCompact?: boolean }) {
  const width = useReaderWidth()
  const [docked, setDocked] = useState(autoOpen)
  const [compact, setCompact] = useState(initialCompact)
  const [drawer, setDrawer] = useState(false)
  const [maximized, setMaximized] = useState(false)
  const visible = compact ? drawer : docked
  // Measure the split itself: open menus and tiled windows reduce the room
  // available for a 360px list and a usable reader even on a wide display.
  const measure = useCallback((element: HTMLDivElement | null) => {
    if (!element) return
    let narrow: boolean | undefined
    const resize = (width: number) => {
      if (!width || narrow === (width < 720)) return
      narrow = width < 720
      setCompact(narrow)
      setDrawer(false)
      setMaximized(false)
    }
    resize(element.clientWidth)
    const observer = new ResizeObserver(([entry]) => resize(entry.contentRect.width))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const storageKey = `canvas:readerSelection:${scope}`
  const [selected, setSelected] = useState<number | null>(() => {
    try { return Number(sessionStorage.getItem(storageKey)) || null } catch { return null }
  })
  const document = !visible || loading ? null : documents.find(item => item.id === selected) ?? documents[0] ?? null
  const open = useCallback((item: Document, workspace: string) => {
    if (workspace !== workspaceId) return
    if (compact) setDrawer(true)
    else setDocked(true)
    setSelected(item.id)
    try { sessionStorage.setItem(storageKey, String(item.id)) } catch { /* Keep selection in memory. */ }
  }, [workspaceId, storageKey, compact])
  const close = useCallback(() => {
    if (compact) setDrawer(false)
    else setDocked(false)
    setMaximized(false)
  }, [compact])
  useEscapeClose(close, compact && drawer && !maximized)
  const value = useMemo<SideViewContextValue>(() => ({
    entry: document ? { document, workspaceId } : null,
    location: document ? { workspaceId, documentId: document.id, section: 'view', maximized } : null,
    update: change => { if (change.maximized !== undefined) setMaximized(change.maximized) },
    alwaysOn: true, open, preview: open, replace: open, close,
  }), [document, workspaceId, open, maximized, close])
  return <SideViewContext.Provider value={value}>
    <div ref={measure} data-always-reader className="relative flex overflow-clip h-full min-h-0 min-w-0 flex-1 gap-shell">
      <div inert={compact && drawer} className="flex min-h-0 min-w-list-floor flex-1 flex-col overflow-auto">{children}</div>
      {compact && drawer && <div aria-hidden className="absolute inset-0 z-10 bg-scrim animate-fade-in" onClick={close} />}
      {visible && <aside data-reader-pane aria-label="Document reading pane"
        ref={compact ? focusDrawer : undefined} tabIndex={compact ? -1 : undefined}
        style={compact ? undefined : { width: width ? `${width}px` : '50%' }}
        className={compact
          ? 'absolute inset-y-0 right-0 z-20 flex w-[min(100%,max(420px,80%))] overflow-hidden border-l bg-card shadow-elevation-5 animate-enter-right'
          : 'relative flex min-h-0 min-w-0 overflow-hidden border-l bg-card'}>
        {!compact && <ReaderResizeHandle edge="left" />}
        {document ? <DocumentSideCard key={`${workspaceId}:${document.id}`} /> :
          <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground" role="status">
            {loading ? 'Loading documents…' : 'No documents in this list'}
          </div>}
      </aside>}
    </div>
  </SideViewContext.Provider>
}
