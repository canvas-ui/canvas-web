import { emailSender } from '@/lib/email-sender'
import { DocumentIcon } from '@/components/common/DocumentIcon'
import { useEffect, useState } from 'react'
import DOMPurify from 'dompurify'
import { Download, FileText, Code, Image, ImageOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useDocumentContent } from './public-share'
import type { RendererProps } from './types'
import { useEmailBody } from './use-email-body'

interface EmailParty { address?: string; name?: string }
interface EmailAttachment {
  filename?: string
  contentType?: string
  size?: number
  contentId?: string
  isInline?: boolean
  url?: string
}

function partyLabel(p: string | EmailParty | undefined | null): string {
  if (!p) return ''
  if (typeof p === 'string') return p
  if (p.name && p.address) return `${p.name} <${p.address}>`
  return p.address || p.name || ''
}

function partiesLabel(list: unknown): string {
  if (!list) return ''
  const arr = Array.isArray(list) ? list : [list]
  return arr.map((p) => partyLabel(p as string | EmailParty)).filter(Boolean).join(', ')
}

function formatSize(size?: number): string {
  if (!Number.isFinite(size)) return ''
  const n = Number(size)
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

// Sanitize an email HTML body and wrap it in a self-contained document served
// from a blob: URL inside a fully sandboxed iframe. Defense in depth:
//   1. DOMPurify strips scripts/embeds/forms.
//   2. iframe sandbox="" (no scripts, no same-origin, no top-nav).
//   3. Embedded CSP meta: data: images and inline styles only; https: images
//      are added only when the user opts in via "Show remote images".
// cid: inline images are substituted with data: URLs built from the attachment
// blobs (matched on contentId). data:, not blob:, on purpose — the sandboxed
// frame has an opaque origin and cannot fetch the parent origin's blob: URLs.
// Unresolved cid refs and (when not allowed) remote image srcs are stripped so
// the frame shows clean placeholders instead of CSP-broken image icons.
function buildEmailHtmlBlob(
  rawHtml: string,
  cidMap: Map<string, string>,
  allowRemote: boolean,
): { url: string; remoteCount: number } {
  let remoteCount = 0
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'IMG') {
      const src = node.getAttribute('src') || ''
      const lower = src.toLowerCase()
      if (lower.startsWith('cid:')) {
        const cid = src.slice(4).replace(/^<|>$/g, '')
        const dataUrl = cidMap.get(cid) || cidMap.get(`<${cid}>`)
        if (dataUrl) node.setAttribute('src', dataUrl)
        else node.removeAttribute('src')
      } else if (lower.startsWith('http:') || lower.startsWith('https:') || lower.startsWith('//')) {
        remoteCount++
        if (allowRemote) {
          // Never mixed content inside the frame.
          node.setAttribute('src', src.replace(/^http:/i, 'https:').replace(/^\/\//, 'https://'))
        } else {
          node.removeAttribute('src')
        }
      }
    }
    if (node.tagName === 'A') {
      node.setAttribute('target', '_blank')
      node.setAttribute('rel', 'noopener noreferrer')
    }
  })
  try {
    const clean = DOMPurify.sanitize(rawHtml, {
      FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'base', 'link', 'meta'],
      FORBID_ATTR: ['srcset'],
    })
    const csp = `default-src 'none'; img-src data:${allowRemote ? ' https:' : ''}; style-src 'unsafe-inline'`
    const doc = `<!doctype html><html><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<style>html{overflow:auto}body{margin:12px;font:14px/1.5 system-ui,sans-serif;color:#1a1a1a;background:#fff}@media(max-width:480px){body{margin:8px}}</style>
</head><body>${clean}</body></html>`
    // charset both in the blob type and as <meta>: without either, the blob
    // document defaults to the locale charset and UTF-8 bodies render mojibake.
    const url = URL.createObjectURL(new Blob([doc], { type: 'text/html;charset=utf-8' }))
    return { url, remoteCount }
  } finally {
    DOMPurify.removeHook('afterSanitizeAttributes')
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

export function EmailRenderer(props: RendererProps) {
  return <EmailMessage key={`${props.workspaceId}:${props.document.id}`} {...props} />
}

function EmailMessage({ workspaceId, document: doc, className = '' }: RendererProps) {
  const { fetchBlob, download } = useDocumentContent(workspaceId)
  const data = (doc.data || {}) as Record<string, unknown>
  const attachments = (Array.isArray(data.attachments) ? data.attachments : []) as EmailAttachment[]
  const { body: bodyText, bodyHtml, loading, error: bodyError } = useEmailBody(workspaceId, doc)

  const [htmlUrl, setHtmlUrl] = useState<string | null>(null)
  const [showPlain, setShowPlain] = useState(false)
  const [showRemoteImages, setShowRemoteImages] = useState(false)
  const [remoteImageCount, setRemoteImageCount] = useState(0)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!bodyHtml || showPlain) return
    let cancelled = false
    const created: string[] = []

    const inline = attachments.filter((a) => a.contentId && a.url)
    Promise.all(
      inline.slice(0, 20).map(async (a) => {
        try {
          const { blob } = await fetchBlob(doc.id, { url: a.url })
          // data: URL, not blob: — the sandboxed (opaque-origin) iframe cannot
          // load the parent origin's blob: URLs.
          const u = await blobToDataUrl(blob)
          return [String(a.contentId).replace(/^<|>$/g, ''), u] as const
        } catch {
          return null
        }
      }),
    ).then((pairs) => {
      if (cancelled) return
      const cidMap = new Map(pairs.filter(Boolean) as Array<readonly [string, string]>)
      const { url, remoteCount } = buildEmailHtmlBlob(bodyHtml, cidMap, showRemoteImages)
      created.push(url)
      setHtmlUrl(url)
      setRemoteImageCount(remoteCount)
    }).catch((e) => { if (!cancelled) setError(String(e instanceof Error ? e.message : e)) })

    return () => {
      cancelled = true
      created.forEach((u) => URL.revokeObjectURL(u))
      setHtmlUrl(null)
    }
    // attachments derives from doc.data — doc.id is the stable dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, doc.id, bodyHtml, showPlain, showRemoteImages])

  const date = typeof data.date === 'string' ? new Date(data.date).toLocaleString() : null
  const visibleAttachments = attachments.filter((a) => !a.isInline || !a.contentId)

  const onDownloadAttachment = async (a: EmailAttachment) => {
    if (!a.url) return
    try { await download(doc.id, a.filename || 'attachment', { url: a.url }) }
    catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }

  return (
    <div className={`flex h-full min-h-0 min-w-0 flex-col gap-3 ${className}`}>
      {/* Header */}
      <div className="shrink-0 rounded-md border bg-muted/30 p-2 text-sm sm:p-3">
        <div className="flex flex-wrap items-start justify-between gap-2 sm:gap-3">
          <div className="min-w-0 flex-1 basis-64 space-y-1">
            <div className="flex items-center gap-2">
              <DocumentIcon document={doc} chip />
              <div className="truncate text-base font-semibold">{String(data.subject ?? '(no subject)')}</div>
            </div>
            <details className="sm:hidden">
              <summary className="cursor-pointer text-xs">
                <span className="inline-block max-w-[85%] truncate align-bottom">{emailSender(data.from).label}</span>
                <span className="ml-2 text-muted-foreground">Details</span>
              </summary>
              <div className="mt-2 space-y-1 break-words text-xs">
            <div><span className="text-muted-foreground">From:</span> {partiesLabel(data.from)}</div>
            {partiesLabel(data.to) && <div><span className="text-muted-foreground">To:</span> {partiesLabel(data.to)}</div>}
            {partiesLabel(data.cc) && <div><span className="text-muted-foreground">Cc:</span> {partiesLabel(data.cc)}</div>}
            {date && <div className="text-xs text-muted-foreground">{date}</div>}
              </div>
            </details>
            <div className="hidden space-y-1 break-words sm:block">
            <div><span className="text-muted-foreground">From:</span> {partiesLabel(data.from)}</div>
            {partiesLabel(data.to) && <div><span className="text-muted-foreground">To:</span> {partiesLabel(data.to)}</div>}
            {partiesLabel(data.cc) && <div><span className="text-muted-foreground">Cc:</span> {partiesLabel(data.cc)}</div>}
            {date && <div className="text-xs text-muted-foreground">{date}</div>}
            </div>
          </div>
          {bodyHtml && (
            <div className="flex max-w-full flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => setShowPlain(!showPlain)}>
                {showPlain ? <Code className="mr-1.5 h-3.5 w-3.5" /> : <FileText className="mr-1.5 h-3.5 w-3.5" />}
                {showPlain ? 'HTML' : 'Plain text'}
              </Button>
              {!showPlain && remoteImageCount > 0 && (
                <Button
                  size="sm"
                  variant={showRemoteImages ? 'secondary' : 'outline'}
                  onClick={() => setShowRemoteImages(!showRemoteImages)}
                  title="Remote images can reveal your IP/read status to the sender"
                >
                  {showRemoteImages
                    ? <ImageOff className="mr-1.5 h-3.5 w-3.5" />
                    : <Image className="mr-1.5 h-3.5 w-3.5" />}
                  {showRemoteImages ? 'Hide remote images' : `Show remote images (${remoteImageCount})`}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>

      {(error || bodyError) && <p className="text-sm text-destructive">{error || bodyError}</p>}

      {/* Keep authored table/image widths; the sandboxed frame scrolls its own
          body horizontally when a formatted email is wider than this pane.
          Fill the space below the header.
          The minimum keeps it usable in short readers, with outer scrolling for attachments. */}
      {loading ? (
        <p className="text-sm text-muted-foreground">Loading message…</p>
      ) : bodyError ? (
        <p className="text-sm text-muted-foreground">{String(data.bodyPreview || 'Message content could not be loaded.')}</p>
      ) : !showPlain && bodyHtml ? (
        htmlUrl
          // Literal white, not a token: this is the email's own canvas, and
          // real-world HTML mail assumes a white ground (dark text, no
          // background set). Theming it would make most messages unreadable.
          ? <iframe src={htmlUrl} sandbox="" title={String(data.subject ?? 'email')} className="min-h-[12rem] w-full flex-1 rounded border bg-white" />
          : <p className="text-sm text-muted-foreground">Rendering...</p>
      ) : (
        <pre className="min-h-[12rem] flex-1 overflow-auto whitespace-pre-wrap rounded bg-muted p-3 text-sm">{bodyText || '(empty body)'}</pre>
      )}
      {/* Attachments */}
      {visibleAttachments.length > 0 && (
        <div className="shrink-0 space-y-1">
          <div className="text-xs font-medium text-muted-foreground">Attachments ({visibleAttachments.length})</div>
          {visibleAttachments.map((a, i) => (
            <div key={a.url || i} className="flex items-center justify-between gap-2 rounded border px-2 py-1.5 text-sm">
              <span className="inline-flex min-w-0 items-center gap-2">
                <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{a.filename || 'attachment'}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{formatSize(a.size)}</span>
              </span>
              {a.url && (
                <button onClick={() => onDownloadAttachment(a)} className="inline-flex shrink-0 items-center gap-1 text-xs text-primary hover:underline">
                  <Download className="h-3 w-3" /> Download
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
