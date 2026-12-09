import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useToast } from '@/components/ui/use-toast'
import { useEscapeClose } from '@/hooks/useEscapeClose'
import { supportsBackendFolders } from '@/lib/backend-folders'
import { getCaptureConfig } from '@/services/captured'
import { downloadLinkToWorkspace, listBackends, type Backend, type LinkDownloadKind, type LinkDownloadOptions } from '@/services/workspace'

const KINDS: Array<{ value: LinkDownloadKind; label: string; hint: string }> = [
  { value: 'auto', label: 'Detect automatically', hint: 'A link to a file (PDF, image, text, archive…) saves that file; arXiv saves the paper PDF; YouTube, Vimeo… save the video; a web page saves the page.' },
  { value: 'file', label: 'The linked file itself', hint: 'Saves exactly the bytes the URL serves.' },
  { value: 'page', label: 'The page as one HTML file', hint: 'Offline copy with images and styles embedded, made by Website capture.' },
  { value: 'website', label: 'The whole website (mirror)', hint: 'Follows links on the same site up to the chosen depth and keeps the site’s folder layout.' },
  { value: 'video', label: 'The video', hint: 'Best video and audio, merged (yt-dlp on the server).' },
]

const DEFAULT_FOLDER = 'Downloads'
const selectClass = 'h-9 w-full rounded-md border border-input bg-background px-2 text-sm outline-none focus:ring-2 focus:ring-ring'
const memoryKey = (workspaceId: string) => `canvas.downloadLink.${workspaceId}`

function remembered(workspaceId: string): Partial<LinkDownloadOptions> {
  try { return JSON.parse(localStorage.getItem(memoryKey(workspaceId)) || '{}') } catch { return {} }
}

const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url } }

const writable = (b: Backend) => b.kind === 'storage' && b.enabled !== false
  && b.config?.readOnly !== true && b.config?.supported !== false

export interface LinkToDownload { documentId: number; url: string }

/**
 * "Download to workspace": save what each link points at (the file, the page
 * or the whole site) as a file document filed beside the link. Opens with the
 * last choices for this workspace, else the primary data store. Several links
 * download one after another under one progress toast that can be stopped.
 */
export function DownloadLinkDialog({ workspaceId, links, skipped = 0, onClose, onDownloaded }: {
  workspaceId: string
  links: LinkToDownload[]
  // Selected documents without an http(s) link, left out of `links`.
  skipped?: number
  onClose: () => void
  onDownloaded?: () => void
}) {
  const { showProgress } = useToast()
  const initial = useMemo(() => remembered(workspaceId), [workspaceId])
  const [kind, setKind] = useState<LinkDownloadKind>(initial.kind || 'auto')
  const [depth, setDepth] = useState(initial.depth || 2)
  const [to, setTo] = useState(initial.to || '')
  const [folder, setFolder] = useState(initial.folder ?? DEFAULT_FOLDER)
  const [backends, setBackends] = useState<Backend[] | null>(null)
  const [captureOn, setCaptureOn] = useState<boolean | null>(null)
  const [error, setError] = useState('')
  useEscapeClose(onClose)

  useEffect(() => {
    let cancelled = false
    listBackends(workspaceId)
      .then(list => { if (!cancelled) setBackends(list.filter(writable)) })
      .catch(e => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)) })
    getCaptureConfig(workspaceId)
      .then(config => { if (!cancelled) setCaptureOn(config.enabled && config.tokenSet) })
      .catch(() => { if (!cancelled) setCaptureOn(false) })
    return () => { cancelled = true }
  }, [workspaceId])

  // A mirror is a folder tree, so it needs a backend that keeps paths.
  const choices = useMemo(
    () => (backends || []).filter(b => kind !== 'website' || supportsBackendFolders(b)),
    [backends, kind],
  )
  const target = choices.find(b => b.address === to)
    || choices.find(b => b.primary) || choices.find(b => b.address === 'workspace:home') || choices[0]
  const hasFolders = supportsBackendFolders(target)
  const hint = KINDS.find(k => k.value === kind)?.hint
  const captureMissing = captureOn === false && (kind === 'page' || kind === 'auto')

  const start = () => {
    if (!target) return
    const options: LinkDownloadOptions = {
      kind, to: target.address,
      ...(hasFolders && folder.trim() ? { folder: folder.trim() } : {}),
      ...(kind === 'website' ? { depth } : {}),
    }
    try { localStorage.setItem(memoryKey(workspaceId), JSON.stringify({ kind, to: target.address, folder, depth })) } catch { /* private mode */ }
    onClose()
    void runDownloads(options)
  }

  const runDownloads = async (options: LinkDownloadOptions) => {
    const where = `${options.to}${options.folder ? `/${options.folder}` : ''}`
    let stopped = false
    const stop = { label: 'Stop', onClick: () => { stopped = true } }
    const single = links.length === 1
    const progress = showProgress({ title: 'Downloading…', description: single ? links[0].url : `0 of ${links.length}`, ...(single ? {} : { action: stop }) })
    let saved = 0, reused = 0
    const failed: Array<{ url: string; reason: string }> = []
    for (const [index, link] of links.entries()) {
      if (stopped) break
      if (!single) progress.update({ title: 'Downloading…', description: `${index + 1} of ${links.length} · ${link.url}`, action: stop })
      try {
        const result = await downloadLinkToWorkspace(workspaceId, link.documentId, options)
        if (result.reused) reused++
        else saved++
        window.dispatchEvent(new CustomEvent('workspace:documents:refresh'))
      } catch (e) {
        failed.push({ url: link.url, reason: e instanceof Error ? e.message : String(e) })
      }
    }
    if (saved || reused) onDownloaded?.()
    if (failed.length) console.warn('Download to workspace failed for', failed)
    if (single) {
      if (failed.length) progress.fail({ title: 'Download failed', description: failed[0].reason, variant: 'destructive' })
      else progress.done({ title: reused ? 'Already downloaded' : 'Saved to workspace', description: where })
      return
    }
    const notRun = links.length - saved - reused - failed.length
    const summary = [
      saved && `${saved} saved`, reused && `${reused} already downloaded`,
      failed.length && `${failed.length} failed`, notRun && `${notRun} not started (stopped)`,
    ].filter(Boolean).join(' · ')
    const failures = failed.slice(0, 3).map(f => `${hostOf(f.url)}: ${f.reason}`).join('; ')
      + (failed.length > 3 ? `; …and ${failed.length - 3} more (see the browser console)` : '')
    const report = { title: summary, description: failed.length ? failures : where }
    if (failed.length && !saved && !reused) progress.fail({ ...report, variant: 'destructive' })
    else progress.done(report)
  }

  return createPortal(
    <div className="fixed inset-0 z-dialog flex items-center justify-center bg-scrim p-4" onClick={onClose}>
      <section role="dialog" aria-modal="true" aria-labelledby="download-link-title"
        className="max-h-viewport-modal w-full max-w-md space-y-4 overflow-y-auto rounded-(--panel-radius) border bg-background p-5 shadow-elevation-4"
        onClick={e => e.stopPropagation()}>
        <div className="space-y-1">
          <h2 id="download-link-title" className="font-semibold">Download to workspace{links.length > 1 ? ` · ${links.length} links` : ''}</h2>
          <p className="break-all text-xs text-muted-foreground">
            {links.length === 1 ? links[0].url : `${links.slice(0, 2).map(l => hostOf(l.url)).join(', ')}${links.length > 2 ? ', …' : ''}`}
          </p>
          {skipped > 0 && <p className="text-xs text-muted-foreground">{skipped} selected item{skipped === 1 ? ' has' : 's have'} no web link and {skipped === 1 ? 'is' : 'are'} left out.</p>}
        </div>
        <form className="space-y-4" onSubmit={e => { e.preventDefault(); start() }}>
          <div className="space-y-1.5">
            <label htmlFor="download-kind" className="text-sm font-medium">Save</label>
            <select id="download-kind" className={selectClass} value={kind} onChange={e => setKind(e.target.value as LinkDownloadKind)}>
              {KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}
            </select>
            {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
            {captureMissing && <p className="text-xs text-amber-700 dark:text-amber-400">
              Website capture is not set up for this workspace (Settings → Connected services), so web pages {kind === 'page' ? 'cannot' : 'will not'} be saved as one file. Choose “The whole website” to mirror a page instead.
            </p>}
          </div>
          {kind === 'website' && (
            <div className="space-y-1.5">
              <label htmlFor="download-depth" className="text-sm font-medium">Link depth</label>
              <Input id="download-depth" type="number" min={1} max={5} className="max-w-24" value={depth}
                onChange={e => setDepth(Math.min(5, Math.max(1, Number(e.target.value) || 1)))} />
              <p className="text-xs text-muted-foreground">1 = this page and the pages it links to on the same site. At most 5.</p>
            </div>
          )}
          <div className="space-y-1.5">
            <label htmlFor="download-backend" className="text-sm font-medium">Storage backend</label>
            <select id="download-backend" className={selectClass} value={target?.address || ''} disabled={!choices.length}
              onChange={e => setTo(e.target.value)}>
              {!backends && <option value="">Loading…</option>}
              {choices.map(b => <option key={b.address} value={b.address}>{b.address}{b.primary ? ' (primary)' : ''}</option>)}
            </select>
            {backends && !choices.length && <p className="text-xs text-destructive">No writable backend{kind === 'website' ? ' with folders' : ''} in this workspace.</p>}
          </div>
          {hasFolders && (
            <div className="space-y-1.5">
              <label htmlFor="download-folder" className="text-sm font-medium">Folder on that backend</label>
              <Input id="download-folder" className="font-mono" placeholder="backend root" value={folder} onChange={e => setFolder(e.target.value)} />
            </div>
          )}
          <p className="text-xs text-muted-foreground">Each download is filed where its link is, related to it, and the link stays.{links.length > 1 ? ' Links download one after another; keep this tab open until the progress finishes.' : ''}</p>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!target || (kind === 'page' && captureOn === false)}>
              <Download className="mr-1.5 h-4 w-4" />Download
            </Button>
          </div>
        </form>
      </section>
    </div>, window.document.body,
  )
}
