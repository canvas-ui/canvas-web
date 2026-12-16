import { API_ROUTES } from '@/config/api'
import { api } from '@/lib/api'
import { isTextBackedFile } from '@/lib/text-document'
import { DEFAULT_TOOLBOX_SORT, type Document } from '@/types/workspace'
import { buildContentApiPath, thumbnailUrl, workspaceDocumentsUrl } from './workspace'
import {
  API_CACHE, CONTENT_CACHE, evictToBudget, getOfflineSettings, getPinScope,
  savePinScope, pinnedSizes, recordEntry, unpinExcept, pinScopeId, normalizePinPath,
  type PinScope, type EntryKind,
} from '@/lib/offline'

export interface PinProgress {
  done: number
  total: number
  bytes: number
}

export interface PinScopeTarget {
  workspaceRef: string
  path: string
  treeName: string
  treeType: 'context' | 'directory'
  wholeWorkspace?: boolean
  schema?: string
}

// Use the same URLs as the renderers, including the version of mutable bodies.
function contentUrls(workspace: string, doc: Document) {
  const urls = new Set<string>()
  const version = doc.checksumArray?.[0]
  if (/^data\/schema\/(?:message\/)?email(?:\/|$)/.test(doc.schema)) {
    urls.add(buildContentApiPath(workspace, doc.id, { format: 'email', version: version || doc.updatedAt }))
  }
  // An IMAP message has both a readable body and a stored RFC 822 original.
  const stored = doc.locations?.some(location => location.url?.startsWith('stored://') &&
    location.status !== 'deleted' && location.status !== 'not-found')
  if (stored || doc.schema === 'data/schema/file' || doc.schema === 'data/schema/drawing') {
    const mutable = doc.schema === 'data/schema/drawing' || isTextBackedFile(doc)
    urls.add(buildContentApiPath(workspace, doc.id, { version: mutable ? version : undefined }))
  }
  if (Array.isArray(doc.data?.attachments)) {
    for (const attachment of doc.data.attachments) {
      if (attachment?.url) urls.add(buildContentApiPath(workspace, doc.id, { url: attachment.url }))
    }
  }
  return urls
}

const headers = { 'X-Canvas-Pin': '1' }
const pageSize = 50

export async function warmPinScope(target: PinScopeTarget, onProgress?: (p: PinProgress) => void): Promise<PinScope> {
  const { workspaceRef, treeName, treeType, schema, wholeWorkspace } = target
  const settings = await getOfflineSettings()
  if (!settings.enabled) throw new Error('Enable the offline cache first')
  if (settings.excludedWorkspaces.includes(workspaceRef)) throw new Error(`Workspace "${workspaceRef}" is excluded from offline caching`)
  if (new URL(API_ROUTES.workspaces, location.href).origin !== location.origin) {
    throw new Error('Offline pins require a same-origin Canvas server')
  }

  const path = normalizePinPath(target.path)
  const id = pinScopeId(workspaceRef, treeName, path, schema, wholeWorkspace)
  const previous = await getPinScope(id)
  const sizes = await pinnedSizes()
  let remaining = settings.budgetBytes - Array.from(sizes.values()).reduce((a, b) => a + b, 0)
  const content = await caches.open(CONTENT_CACHE)
  const json = await caches.open(API_CACHE)
  const urls = new Set<string>()
  const seen = new Set<number>()
  let bytes = 0, done = 0, total = 0, failed = 0
  let truncated = false
  let exhausted = false
  const progress = () => onProgress?.({ done, total, bytes })

  // Reserve synchronously across workers. Only completed writes count as pins.
  async function store(url: string, kind: EntryKind, blob: Blob, hit = false) {
    const delta = blob.size - (sizes.get(url) ?? 0)
    if (delta > remaining && delta > 0) {
      truncated = true
      if (kind === 'api' || remaining <= 0) exhausted = true
      return false
    }
    remaining -= delta
    try {
      if (!hit) await (kind === 'api' ? json : content).put(url, new Response(blob))
      await recordEntry(url, kind, blob.size, true)
    } catch (error) {
      remaining += delta
      throw error
    }
    urls.add(url)
    bytes += blob.size
    return true
  }

  async function pinContent(path: string, optional = false) {
    const url = new URL(path, location.href).href
    const hit = await content.match(url, { ignoreVary: true })
    const token = localStorage.getItem('authToken')
    const response = hit ?? await fetch(url, { headers: token ? { ...headers, Authorization: `Bearer ${token}` } : headers })
    if (response.status !== 200) {
      if (optional) return
      throw new Error(`HTTP ${response.status}`)
    }
    const length = Number(response.headers.get('content-length'))
    if (length > Math.max(remaining, 0) + (sizes.get(url) ?? 0) && !response.headers.has('content-encoding')) {
      await response.body?.cancel()
      truncated = true
      return false
    }
    return store(url, 'content', await response.blob(), !!hit)
  }

  async function pinJson<T>(path: string) {
    const url = new URL(path, location.href).href
    const envelope = await api.getEnvelope<T>(path, { headers, quiet: true })
    const blob = new Blob([JSON.stringify(envelope)], { type: 'application/json' })
    return await store(url, 'api', blob) ? envelope : null
  }

  async function pinDocument(doc: Document) {
    try {
      const detail = await pinJson<Document>(`${API_ROUTES.workspaces}/${encodeURIComponent(workspaceRef)}/documents/${doc.id}`)
      if (!detail) return
      let incomplete = false
      for (const url of contentUrls(workspaceRef, detail.payload ?? doc)) {
        try {
          if (!await pinContent(url)) incomplete = true
        } catch { incomplete = true }
      }
      if (!incomplete && /^(image\/|application\/pdf)/.test(doc.metadata?.contentType)) {
        await pinContent(thumbnailUrl(workspaceRef, doc.id, 128, doc.checksumArray?.[0]), true)
      }
      if (incomplete) failed++
    } catch { failed++ }
    done++
    progress()
  }

  try {
    for (let page = 1; !exhausted; page++) {
      const url = workspaceDocumentsUrl(workspaceRef, path, schema ? [schema] : [], {
        treeName, treeType, scope: wholeWorkspace ? 'workspace' : 'path', limit: pageSize, page, ...DEFAULT_TOOLBOX_SORT,
      })
      const envelope = await pinJson<Document[]>(url)
      if (!envelope) break
      const rows = envelope.payload ?? []
      total = envelope.totalCount ?? done + rows.length
      const docs = rows.filter(doc => {
        if (seen.has(doc.id)) return false
        seen.add(doc.id)
        return true
      })
      if (!docs.length) {
        if (rows.length || done < total) throw new Error('Incomplete document listing. Retry the pin.')
        break
      }
      progress()
      let cursor = 0
      const worker = async () => {
        while (!exhausted && cursor < docs.length) await pinDocument(docs[cursor++])
      }
      await Promise.all(Array.from({ length: Math.min(3, docs.length) }, worker))
      if (envelope.totalCount != null && done >= total) break
    }

    // A partial refresh cannot establish which previous documents departed.
    if (previous && (failed || truncated)) {
      for (const url of previous.urls) {
        if (!urls.has(url) && sizes.has(url)) {
          urls.add(url)
          bytes += sizes.get(url)!
        }
      }
    }
    const scope = { id, workspaceRef, treeName, treeType, schema, wholeWorkspace, path, urls: [...urls],
      bytes, documents: done, warmedAt: Date.now(), truncated, failed }
    await savePinScope(scope)
    if (previous) await unpinExcept(previous.urls.filter(url => !urls.has(url)))
    return scope
  } catch (error) {
    await unpinExcept([...urls])
    throw error
  } finally {
    await evictToBudget(settings.budgetBytes)
  }
}
