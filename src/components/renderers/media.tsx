import { ImageLightbox } from '@/components/canvas/widgets/image-grid'
import { useContext, useEffect, useMemo, useState } from 'react'
import { ZoomableImage } from '@/components/common/zoomable-image'
import { useIsMobile, useMediaQuery } from '@/hooks/use-mobile'
import { Download } from 'lucide-react'
import { isImageDoc } from '@/components/canvas/widgets/useCanvasImages'
import { DocumentMaximizeContext, DocumentStepContext } from '@/components/common/document-host'
import { StepArrows } from '@/components/common/step-arrows'
import { useStepControls, type Step } from '@/components/common/use-step-controls'
import { sequenceAround, useDocumentSequence } from '@/lib/document-sequence'
import { IMAGE_PREVIEW_SIZE } from './image-preview'
import { useDocumentBlobUrl, useDocumentStreamSrc } from './useDocumentBlobUrl'
import { PdfViewer } from './PdfViewer'
import { useDocumentThumbnail } from './useDocumentThumbnail'
import { useDocumentContent } from './public-share'
import { getLocationFilename } from '@/lib/document-display'
import type { RendererProps } from './types'

// Share-aware "Download original" button — hits the content endpoint with
// download=1 (Content-Disposition: attachment) via an authed fetch, so no token
// is ever placed in a URL. Shared by the media renderers.
export function DownloadButton({ workspaceId, document }: RendererProps) {
  const { download } = useDocumentContent(workspaceId)
  const [busy, setBusy] = useState(false)
  const filename = getLocationFilename(document) || `document-${document.id}`
  return (
    <button
      type="button"
      onClick={async () => { setBusy(true); try { await download(document.id, filename) } finally { setBusy(false) } }}
      disabled={busy}
      className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
    >
      <Download className="h-3.5 w-3.5" />
      {busy ? 'Preparing…' : 'Download'}
    </button>
  )
}

// Small blob-backed media renderers. Kept together — they share the exact
// fetch/loading/error skeleton and differ only in the final element.

function MediaShell({ error, loading, children }: { error: string | null; loading: boolean; children: React.ReactNode }) {
  if (error) return <p className="text-sm text-destructive">{error}</p>
  if (loading) return <p className="text-sm text-muted-foreground">Loading preview...</p>
  return <>{children}</>
}

// Previews already requested, so revisiting a picture does not warm its
// neighbours again.
const warmedPreviews = new Set<string>()

export function ImageRenderer({ workspaceId, document: doc, className = '' }: RendererProps) {
  const maximize = useContext(DocumentMaximizeContext)
  const showDocument = useContext(DocumentStepContext)
  const sequence = useDocumentSequence()
  const pictures = useMemo(() => sequenceAround(sequence, workspaceId, doc, isImageDoc), [sequence, workspaceId, doc])
  const [gallery, setGallery] = useState<typeof pictures | null>(null)
  const { docs, index } = showDocument ? pictures : { docs: [doc], index: 0 }
  const hasPrev = index > 0
  const hasNext = index < docs.length - 1
  const onStep = (step: Step) => { const next = docs[index + step]; if (next) showDocument?.(next) }
  const [zoomed, setZoomed] = useState(false)
  const [hovered, setHovered] = useState(false)
  const { visible, wake, swipeHandlers } = useStepControls({ hasPrev, hasNext, onStep, zoomed, keys: !gallery && (!!maximize?.maximized || hovered) })
  const isMobile = useIsMobile()
  const isTouch = useMediaQuery('(pointer: coarse)')
  // Server-downscaled preview (falls back to full bytes only if no thumbnail
  // exists). Content checksum as cache version: immutable files keep a stable
  // key, editable previews (drawings) roll to a fresh URL per edit.
  const { blobUrl, error, loading } = useDocumentThumbnail(workspaceId, doc.id, IMAGE_PREVIEW_SIZE, { version: doc.checksumArray?.[0] ?? null })
  const { fetchBlob, fetchThumbnail } = useDocumentContent(workspaceId)
  const filename = getLocationFilename(doc) || `document-${doc.id}`
  const [downloading, setDownloading] = useState(false)

  // Warm the neighbours' previews so stepping does not wait on the server.
  const neighbours = [docs[index + 1], docs[index - 1]].filter(Boolean).map(d => [d.id, d.checksumArray?.[0] ?? null] as const)
  const neighboursKey = JSON.stringify(neighbours)
  useEffect(() => {
    for (const [id, version] of JSON.parse(neighboursKey) as Array<[number, string | null]>) {
      const key = `${workspaceId}:${id}:${version}`
      if (warmedPreviews.has(key)) continue
      if (warmedPreviews.size > 500) warmedPreviews.clear()
      warmedPreviews.add(key)
      fetchThumbnail(id, IMAGE_PREVIEW_SIZE, version).catch(() => warmedPreviews.delete(key))
    }
  }, [neighboursKey, workspaceId, fetchThumbnail])

  // Fetch the FULL original only on demand, then trigger a browser download.
  // Share-aware (fetchBlob) so it works on public canvases too.
  const downloadOriginal = async () => {
    setDownloading(true)
    try {
      const { blob } = await fetchBlob(doc.id)
      const url = URL.createObjectURL(blob)
      const a = window.document.createElement('a')
      a.href = url
      a.download = filename
      window.document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 30_000)
    } finally {
      setDownloading(false)
    }
  }

  return (
    <MediaShell error={error} loading={loading}>
      {blobUrl && (
        <div className={`flex h-full min-h-0 flex-col gap-2 ${className}`}>
          <div
            className="relative flex min-h-0 flex-1 flex-col"
            onMouseMove={wake}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            {...swipeHandlers}
          >
            {isMobile || isTouch ? (
              <div className="min-h-0 flex-1">
                <ZoomableImage
                  src={blobUrl}
                  alt={filename}
                  onZoomChange={setZoomed}
                  onOpenGallery={() => setGallery(pictures)}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
            ) : (
              <img
                src={blobUrl}
                alt={filename}
                draggable={false}
                onDoubleClick={maximize ? (event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  maximize.toggle()
                } : undefined}
                title={maximize ? (maximize.maximized ? 'Double-click to restore' : 'Double-click to maximize') : undefined}
                className={`min-h-0 w-full flex-1 object-contain ${maximize ? (maximize.maximized ? 'cursor-zoom-out' : 'cursor-zoom-in') : ''}`}
              />
            )}
            <StepArrows hasPrev={hasPrev} hasNext={hasNext} onStep={onStep} visible={visible} />
          </div>
          {gallery && (
            <ImageLightbox workspaceId={workspaceId} {...gallery}
              onNavigate={index => setGallery({ ...gallery, index })}
              onClose={() => setGallery(null)} />
          )}
          <div className="flex shrink-0 items-center gap-3">
            <button
              type="button"
              onClick={downloadOriginal}
              disabled={downloading}
              className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {downloading ? 'Preparing…' : 'Download original'}
            </button>
            {isMobile || isTouch ? (
              <button type="button" className="touch-target text-xs text-muted-foreground" onClick={() => setGallery(pictures)}>
                Open gallery
              </button>
            ) : docs.length > 1 && (
              <span className="text-xs text-muted-foreground">
                {index + 1} / {docs.length}
              </span>
            )}
          </div>
        </div>
      )}
    </MediaShell>
  )
}

export function AudioRenderer({ workspaceId, document, className = '' }: RendererProps) {
  // Stream via a direct (range-capable) URL — no full-file download.
  const { src, error, loading } = useDocumentStreamSrc(workspaceId, document.id)
  return (
    <MediaShell error={error} loading={loading}>
      {src && (
        <div className={`space-y-2 ${className}`}>
          <audio src={src} controls preload="metadata" className="w-full" />
          <DownloadButton workspaceId={workspaceId} document={document} />
        </div>
      )}
    </MediaShell>
  )
}

export function VideoRenderer({ workspaceId, document, className = '' }: RendererProps) {
  // Stream directly from the content endpoint (HTTP Range → seek + no upfront
  // full-file download). Auth rides on a short-lived media cookie (mintTicket
  // inside the hook); the server sets a real Content-Type via its filename
  // fallback, so a generic stored contentType no longer blocks playback.
  const { src, error, loading } = useDocumentStreamSrc(workspaceId, document.id)
  const [playError, setPlayError] = useState(false)
  return (
    <MediaShell error={error} loading={loading}>
      {src && (
        <div className={`space-y-2 ${className}`}>
          {/* playsInline is REQUIRED for inline playback on iOS / iOS-PWA.
              preload=metadata avoids buffering the whole file up front. */}
          <video
            src={src}
            controls
            playsInline
            preload="metadata"
            onError={() => setPlayError(true)}
            className="max-h-viewport-pane w-full rounded border"
          />
          {playError && (
            <p className="text-xs text-muted-foreground">
              This video can’t be played inline in your browser. Download it to view.
            </p>
          )}
          <DownloadButton workspaceId={workspaceId} document={document} />
        </div>
      )}
    </MediaShell>
  )
}

export function PdfRenderer({ workspaceId, document, className = '' }: RendererProps) {
  // Re-type a generic blob to application/pdf so the iframe viewer engages.
  const { blobUrl, blob, error, loading } = useDocumentBlobUrl(workspaceId, document.id, { typeHint: 'application/pdf' })
  const filename = getLocationFilename(document) || `document-${document.id}`
  return (
    <MediaShell error={error} loading={loading}>
      {blobUrl && (
        <div className={`flex h-full min-h-0 flex-col gap-2 ${className}`}>
          {/* Native iframe viewer on desktop, pdf.js canvases on mobile (no
              inline PDF plugin there — a blob: iframe renders blank). */}
          <PdfViewer blob={blob} blobUrl={blobUrl} filename={filename} className="min-h-0 flex-1" />
          <div>
            <DownloadButton workspaceId={workspaceId} document={document} />
          </div>
        </div>
      )}
    </MediaShell>
  )
}
