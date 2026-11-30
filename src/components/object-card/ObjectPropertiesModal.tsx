import { useContext, useLayoutEffect, useState } from 'react'
import { SideViewContext } from '@/components/shell/use-side-view'
import { DocumentMaximizeContext, DocumentStepContext } from '@/components/common/document-host'
import { useDocumentOpenMode } from '@/lib/document-open-mode'
import { createPortal } from 'react-dom'
import { ExternalLink, Maximize2, Minimize2 } from 'lucide-react'
import { ObjectPropertiesCard, type ObjectCardTab } from './ObjectPropertiesCard'
import { getDocumentDisplayInfo, getExternalUrl } from '@/lib/document-display'
import { useToolboxOptional } from '@/components/toolbox/use-toolbox'
import { useEscapeClose } from '@/hooks/useEscapeClose'
import { useLiveDocument } from '@/hooks/useLiveDocument'
import { cn } from '@/lib/utils'
import type { Document } from '@/types/workspace'

interface ObjectPropertiesModalProps {
  document: Document | null
  isOpen: boolean
  onClose: () => void
  // Optional to match legacy row props; tabs need it for fetches — resolved to ''.
  workspaceId?: string
  initialTab?: ObjectCardTab
  initialEdit?: boolean
}

// Centered-modal host for the object properties card (list "view details" /
// "edit" actions). The side-view host is DocumentSideCard.
// All document-view entry points (including boards and widgets) share the
// preference here. Explicit Edit/tab actions retain their requested modal.
export function ObjectPropertiesModal(props: ObjectPropertiesModalProps) {
  const mode = useDocumentOpenMode()
  const sideView = useContext(SideViewContext)
  const { document, workspaceId, isOpen, onClose, initialEdit, initialTab } = props
  const toSide = (mode === 'side' || sideView?.alwaysOn === true) && !!sideView && !!workspaceId && !initialEdit && !initialTab
  useLayoutEffect(() => {
    if (!toSide || !isOpen || !document || !workspaceId || !sideView) return
    const open = sideView.preview ?? sideView.open
    open(document, workspaceId)
    onClose()
  }, [toSide, isOpen, document, workspaceId, sideView, onClose])
  return toSide ? null : <DocumentModal {...props} />
}

function DocumentModal({ document: opened, isOpen, onClose, workspaceId, initialTab, initialEdit }: ObjectPropertiesModalProps) {
  const [fullscreen, setFullscreen] = useState(false)
  const toolbox = useToolboxOptional()
  // Previous / next inside the dialog (the picture viewer) replaces what the
  // list opened, until the list opens something else.
  const [stepped, setStepped] = useState<{ from: number | undefined; to: Document } | null>(null)
  const shown = stepped && stepped.from === opened?.id ? stepped.to : opened
  // `shown` is a list snapshot — an edit saved inside the card never
  // updates it, so re-read the document after every change and render that.
  const { document, refresh } = useLiveDocument(workspaceId, shown)
  useEscapeClose(() => fullscreen ? setFullscreen(false) : onClose(), isOpen && !!document)

  if (!isOpen || !document) return null

  // In fullscreen, leave the open toolbox column (ContentArea renders it as a
  // ~420px right-hand panel on desktop) uncovered AND clickable — reading an
  // email fullscreen while pasting bits of it into an agent chat is the whole
  // point. The overlay simply stops before the panel, so the toolbox stays
  // interactive above/beside the modal.
  const toolboxOpen = Boolean(toolbox?.state.t1Open || toolbox?.state.t2Open)
  const shrinkForToolbox = fullscreen && toolboxOpen

  // Portal to <body>: hosts can sit inside transformed ancestors (grid-layout
  // widgets, animated drawers) where `fixed` resolves against the transform —
  // the classic off-center-modal-on-mobile bug.
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      className={cn(
        'fixed inset-0 z-50 flex items-center justify-center bg-scrim',
        fullscreen ? 'p-0' : 'p-4 max-md:p-2',
        shrinkForToolbox && 'md:right-[min(436px,90vw)]',
      )}
      onClick={onClose}
    >
      <div
        className={cn(
          'flex w-full flex-col border bg-background max-md:h-full max-md:max-w-none',
          fullscreen
            ? 'h-full max-w-none rounded-none md:rounded-(--panel-radius) md:m-2 md:h-[calc(var(--viewport-h)-1rem)]'
            : 'h-viewport-card max-w-3xl rounded-(--panel-radius)',
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between p-4 pb-2">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-bold">{getDocumentDisplayInfo(document).title}</h2>
            <p className="text-xs text-muted-foreground">ID: {document.id} · {document.schema}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {/* Synced/linked documents keep a web permalink (GitHub issue,
                calendar event, tab URL) — surface it right in the header. */}
            {(() => {
              const externalUrl = getExternalUrl(document)
              return externalUrl ? (
                <a
                  href={externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-sm p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
                  title={`Open original: ${externalUrl}`}
                  aria-label="Open original"
                >
                  <ExternalLink className="h-4 w-4" />
                </a>
              ) : null
            })()}
            <button
              onClick={() => setFullscreen(!fullscreen)}
              className="hidden rounded-sm p-2 hover:bg-muted md:block"
              title={fullscreen ? 'Restore' : 'Fullscreen'}
              aria-label={fullscreen ? 'Restore' : 'Fullscreen'}
            >
              {fullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            <button onClick={onClose} className="rounded-sm p-2 hover:bg-muted" title="Close">✕</button>
          </div>
        </div>
        <div className="min-h-0 flex-1">
          <DocumentMaximizeContext.Provider value={{ maximized: fullscreen, toggle: () => setFullscreen(value => !value) }}>
            <DocumentStepContext.Provider value={next => setStepped({ from: opened?.id, to: next })}>
              <ObjectPropertiesCard
                key={document.id}
                document={document}
                workspaceId={workspaceId ?? ''}
                initialTab={initialTab}
                initialEdit={initialEdit}
                onChanged={refresh}
                onNavigate={onClose}
              />
            </DocumentStepContext.Provider>
          </DocumentMaximizeContext.Provider>
        </div>
      </div>
    </div>,
    window.document.body,
  )
}
