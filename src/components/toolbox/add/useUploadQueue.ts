import { useCallback, useEffect, useRef, useState } from 'react'
import { backendUploadKey, numberedFilename, type BackendUploadTarget } from '@/lib/backend-upload'
import { sha256File } from '@/lib/sha256'
import { transferSlots, type TransferLane } from '@/lib/transfer-slots'
import {
  RESUMABLE_MIN_BYTES,
  checkWorkspaceBlobs,
  uploadWorkspaceBlobWithProgress,
  uploadBackendFileWithProgress,
  type BlobUploadResult,
} from '@/services/blobs'
import { submitDocuments, linkDocuments, notifyWorkspaceDocumentsChanged, resolveUploadWorkspace, resolveBackendUpload, type AddTarget } from './useAddTarget'
import type { UploadStorage } from './useStorageFields'

// Per-file upload pipeline with resume semantics:
//   hash small files locally → batch-ask the server which checksums it already holds →
//   skip the byte transfer for those (content-addressed store) → upload the
//   rest with real progress → insert each File document as its blob lands.
// With a backend picked in the form, or a backend folder as the target, the
// bytes skip the content store: each file is written straight to the backend,
// which indexes it. A picked backend's document is then filed under the
// upload's target; a backend folder is where the document already is.
// Large files upload through resumable sessions (services/blobs.ts): a
// dropped connection continues where the server's copy ends.
// A failed batch is re-runnable: retry (or re-selecting the same files later)
// re-hashes, the exists check marks everything already persisted as done
// instantly, and only the genuinely missing bytes travel again. Documents
// insert per file, so a batch that dies at photo 37 still keeps 1–36.
// Transfers take a slot from the app-wide limiter (lib/transfer-slots.ts), so
// concurrent batches share the connection budget and a small file is never
// queued behind large ones.

export type UploadStatus =
  | 'queued'
  | 'hashing'
  | 'checking'
  | 'uploading'
  | 'linking' // bytes persisted, inserting or filing the File document
  | 'done'
  | 'error'

export interface UploadItem {
  id: string
  file: File
  status: UploadStatus
  /** 0..1 — hashing progress while hashing, bytes sent while uploading. */
  progress: number
  /** Bytes were already server-side; no transfer happened. */
  resumed?: boolean
  error?: string
  docId?: number
}

export interface UploadSummary {
  done: number
  resumed: number
  failed: number
  total: number
  /** Ids of the documents created (or resumed) in this run. */
  docIds: number[]
}

export function itemKey(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`
}

export function summarizeUpload(items: UploadItem[]): UploadSummary {
  return {
    done: items.filter((it) => it.status === 'done').length,
    resumed: items.filter((it) => it.status === 'done' && it.resumed).length,
    failed: items.filter((it) => it.status === 'error').length,
    total: items.length,
    docIds: items.flatMap((it) => (it.status === 'done' && it.docId != null ? [it.docId] : [])),
  }
}

export type BuildUploadDocument = (blob: BlobUploadResult, file: File) => Record<string, unknown>

/** Called with each document a direct backend upload produced, to add what the form collected. */
export type AnnotateUpload = (workspaceName: string, docId: number, file: File) => Promise<void>

interface UploadRunOptions {
  /** Runs on each document a backend indexed itself, which `buildDoc` never sees. */
  annotate?: AnnotateUpload
  /**
   * A name already taken in a backend folder: true stores the file under the
   * next free numbered name, false fails that file. Defaults to true for a
   * backend picked for a virtual-tree target and false for a backend folder.
   */
  numberTaken?: boolean
}

const NAME_ATTEMPTS = 50

/** Create-only write that takes the next free numbered name when `rename` is set. */
async function uploadToBackend(
  workspaceName: string, backend: BackendUploadTarget, file: File, rename: boolean,
  options: { signal: AbortSignal; onProgress: (sent: number, total: number) => void },
) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await uploadBackendFileWithProgress(workspaceName, {
        ...backend, key: backendUploadKey(backend.key, numberedFilename(file.name, attempt)),
      }, file, options)
    } catch (error) {
      const taken = (error as { statusCode?: number }).statusCode === 412
      if (!rename || !taken || attempt >= NAME_ATTEMPTS) throw error
    }
  }
}

/**
 * Runs every non-done item through the pipeline. State lives with the caller
 * (`items` reads it fresh between awaits, `patch` writes it), so the same
 * pipeline serves a form's own queue and the background upload manager.
 */
export async function runUploadPipeline({ target, destination, storage = null, items, patch, buildDoc, annotate, numberTaken, signal }: {
  target: NonNullable<AddTarget>
  destination: { workspaceName: string; backend: BackendUploadTarget | null }
  /** Backend picked for the files of a virtual-tree target. Not used with `destination.backend`. */
  storage?: UploadStorage | null
  items: () => UploadItem[]
  patch: (id: string, changes: Partial<UploadItem>) => void
  buildDoc: BuildUploadDocument
  signal: AbortSignal
} & UploadRunOptions): Promise<void> {
  const { workspaceName } = destination
  // A picked backend receives the files like a backends-tree folder does; the
  // documents are then filed under the target, which is elsewhere.
  const placed = !destination.backend && storage ? storage : null
  const backend: BackendUploadTarget | null = destination.backend ?? (placed && { driver: placed.driver, address: placed.address, key: placed.folder })
  const rename = numberTaken ?? !!placed
  const pending = items().filter((it) => it.status !== 'done')
  // Fresh run over previously failed items: clear stale error state.
  for (const it of pending) patch(it.id, { status: 'queued', progress: 0, error: undefined })

  const lane = (file: File): TransferLane => (file.size >= RESUMABLE_MIN_BYTES ? 'large' : 'small')
  const failure = (err: unknown) => (err instanceof DOMException && err.name === 'AbortError'
    ? 'Cancelled'
    : err instanceof Error ? err.message : 'Upload failed')

  try {
    if (backend) {
      // Upload bytes straight to the selected backend folder. The server
      // indexes the resulting file, so never import a second DB document.
      await Promise.all(pending.map(async (it) => {
        try {
          const release = await transferSlots.acquire(lane(it.file), signal)
          let result: Awaited<ReturnType<typeof uploadToBackend>>
          try {
            patch(it.id, { status: 'uploading', progress: 0, resumed: false })
            result = await uploadToBackend(workspaceName, backend, it.file, rename, {
              signal: signal,
              onProgress: (sent, total) => patch(it.id, { progress: total ? sent / total : 0 }),
            })
          } finally {
            release()
          }
          if (placed && result.docId == null) throw new Error(`Stored as ${result.key}, but the backend has not indexed it yet. Find it in the backends tree.`)
          if (result.docId != null && (placed || annotate)) {
            patch(it.id, { status: 'linking', progress: 1, docId: result.docId })
            if (placed) await linkDocuments(target, [result.docId])
            await annotate?.(workspaceName, result.docId, it.file)
          }
          patch(it.id, { status: 'done', progress: 1, docId: result.docId ?? undefined })
        } catch (error) {
          patch(it.id, { status: 'error', error: failure(error) })
        }
      }))
    } else {
      // Small files are hashed locally (sequential, disk/CPU bound) and
      // checked against the store in one round-trip, so bytes the workspace
      // already holds never travel. Large files are never hashed in the
      // browser: they upload through resumable sessions and the server hashes
      // them, so they start right away instead of waiting for the lookup.
      const checksums = new Map<string, string>()
      const lookup = (async (): Promise<Record<string, BlobUploadResult | null>> => {
        for (const it of pending) {
          if (signal.aborted) throw new DOMException('cancelled', 'AbortError')
          if (lane(it.file) === 'large') continue
          patch(it.id, { status: 'hashing' })
          try {
            const sum = await sha256File(it.file, (f) => patch(it.id, { progress: f }))
            checksums.set(it.id, sum)
            patch(it.id, { status: 'checking', progress: 0 })
          } catch (err) {
            patch(it.id, { status: 'error', error: err instanceof Error ? err.message : 'Failed to read file' })
          }
        }
        if (!checksums.size) return {}
        try {
          return await checkWorkspaceBlobs(workspaceName, [...new Set(checksums.values())])
        } catch {
          // Endpoint unavailable: degrade to plain uploads.
          return {}
        }
      })()
      // Settled through the small files below; this only keeps an abort with none waiting from going unhandled.
      lookup.catch(() => {})

      await Promise.all(pending.map(async (it) => {
        try {
          let checksum: string | undefined
          let blob: BlobUploadResult | null = null
          if (lane(it.file) === 'small') {
            const existing = await lookup
            checksum = checksums.get(it.id)
            if (!checksum) return // reading the file failed; the item already shows why
            blob = existing[checksum] ?? null
          }
          if (blob) {
            patch(it.id, { status: 'linking', progress: 1, resumed: true })
          } else {
            const release = await transferSlots.acquire(lane(it.file), signal)
            try {
              patch(it.id, { status: 'uploading', progress: 0 })
              blob = await uploadWorkspaceBlobWithProgress(workspaceName, it.file, {
                sha256: checksum,
                signal: signal,
                onProgress: (sent, total) => patch(it.id, { progress: total ? sent / total : 0 }),
              })
            } finally {
              release()
            }
            patch(it.id, { status: 'linking', progress: 1 })
          }
          // Insert immediately so a later failure can't orphan this file's
          // work. synapsd upserts by checksum, so re-runs are idempotent.
          const ids = await submitDocuments(target, [buildDoc(blob, it.file)], { refresh: false })
          patch(it.id, { status: 'done', docId: ids[0] })
        } catch (err) {
          patch(it.id, { status: 'error', error: failure(err) })
        }
      }))
    }
  } finally {
    if (signal.aborted) {
      for (const it of items()) {
        if (it.status !== 'done' && it.status !== 'error') patch(it.id, { status: 'error', error: 'Cancelled' })
      }
    }
    // One list reload for the whole batch, however far it got.
    if (items().some((it) => it.status === 'done')) {
      notifyWorkspaceDocumentsChanged(target)
    }
  }
}

interface UseUploadQueue {
  items: UploadItem[]
  running: boolean
  addFiles: (files: File[]) => void
  removeItem: (id: string) => void
  reset: () => void
  /** Runs every non-done item through the pipeline. Resolves with a summary. */
  start: (
    target: AddTarget,
    buildDoc: BuildUploadDocument,
    options?: UploadRunOptions,
  ) => Promise<UploadSummary>
  cancel: () => void
}

export function useUploadQueue(initialFiles: File[] = []): UseUploadQueue {
  const [items, setItems] = useState<UploadItem[]>(() => initialFiles.map((file) => ({ id: itemKey(file), file, status: 'queued', progress: 0 })))
  const [running, setRunning] = useState(false)
  // Mirrors `items` for the async pipeline, which must read fresh state
  // between awaits without re-rendering per read.
  const itemsRef = useRef<UploadItem[]>(items)
  const targetRef = useRef<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  useEffect(() => () => abortRef.current?.abort(), [])

  const setAll = useCallback((next: UploadItem[]) => {
    itemsRef.current = next
    setItems(next)
  }, [])

  const patch = useCallback((id: string, changes: Partial<UploadItem>) => {
    const next = itemsRef.current.map((it) => (it.id === id ? { ...it, ...changes } : it))
    itemsRef.current = next
    setItems(next)
  }, [])

  const addFiles = useCallback((files: File[]) => {
    const existing = new Set(itemsRef.current.map((it) => it.id))
    const added = files
      .filter((f) => !existing.has(itemKey(f)))
      .map<UploadItem>((f) => ({ id: itemKey(f), file: f, status: 'queued', progress: 0 }))
    if (added.length) setAll([...itemsRef.current, ...added])
  }, [setAll])

  const removeItem = useCallback((id: string) => {
    setAll(itemsRef.current.filter((it) => it.id !== id))
  }, [setAll])

  const reset = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    setAll([])
    setRunning(false)
  }, [setAll])

  const cancel = useCallback(() => {
    abortRef.current?.abort()
  }, [])

  const start = useCallback(async (
    target: AddTarget,
    buildDoc: BuildUploadDocument,
    options: UploadRunOptions = {},
  ): Promise<UploadSummary> => {
    if (!target) throw new Error('No active workspace or context to add to')
    const { workspaceName, treeName, path } = await resolveUploadWorkspace(target)
    const backend = treeName === 'backends' ? await resolveBackendUpload(workspaceName, path) : null

    const targetKey = JSON.stringify([workspaceName, treeName, path])
    if (targetRef.current !== null && targetRef.current !== targetKey) {
      setAll(itemsRef.current.map(({ id, file }) => ({ id, file, status: 'queued', progress: 0 })))
    }
    targetRef.current = targetKey

    const abort = new AbortController()
    abortRef.current = abort
    setRunning(true)
    try {
      await runUploadPipeline({ target, destination: { workspaceName, backend }, items: () => itemsRef.current, patch, buildDoc, ...options, signal: abort.signal })
    } finally {
      setRunning(false)
      if (abortRef.current === abort) abortRef.current = null
    }

    return summarizeUpload(itemsRef.current)
  }, [patch, setAll])

  return { items, running, addFiles, removeItem, reset, start, cancel }
}
