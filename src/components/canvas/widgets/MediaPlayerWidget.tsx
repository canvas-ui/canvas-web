import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Music, Play, SkipBack, SkipForward, Video, Youtube } from 'lucide-react'
import { registerWidget } from '../widget-registry'
import type { WidgetProps } from '../widget-types'
import { getDocumentDisplayInfo } from '@/lib/document-display'
import { FILE_SCHEMA, LINK_SCHEMA, TAB_SCHEMA, youTubeVideoId } from '@/components/renderers/types'
import { useDocumentStreamSrc } from '@/components/renderers/useDocumentBlobUrl'
import type { Document } from '@/types/workspace'
import { cn } from '@/lib/utils'
import { getCanvasPlayback, saveCanvasPlayback } from '@/services/screens'
import { pickedIds, useWidgetDocuments } from './usePickedDocuments'

type MediaKind = 'audio' | 'video' | 'youtube'

function mediaKind(doc: Document): MediaKind | null {
  if (doc.schema === FILE_SCHEMA) {
    const mime = String(doc.metadata?.contentType || '')
    if (mime.startsWith('audio/')) return 'audio'
    if (mime.startsWith('video/')) return 'video'
    return null
  }
  if (doc.schema === LINK_SCHEMA || doc.schema === TAB_SCHEMA) {
    return youTubeVideoId(String(doc.data?.url ?? doc.data?.uri ?? '')) ? 'youtube' : null
  }
  return null
}

const KIND_ICON = { audio: Music, video: Video, youtube: Youtube }
const PLAYABLE = { limit: 200, anyOf: ['data/mime/audio', 'data/mime/video', LINK_SCHEMA, TAB_SCHEMA] }

// How often a playing file reports its position to the canvas.
const POSITION_SAVE_MS = 30_000

interface Resume {
  /** Seconds to start from; null while the stored positions are still loading. */
  position: number | null
  save: (position: number, duration: number) => void
}

function FilePlayer({ workspaceId, doc, kind, autoplay, resume, onEnded }: {
  workspaceId: string; doc: Document; kind: 'audio' | 'video'; autoplay: boolean; resume: Resume; onEnded: () => void
}) {
  const { src, error, loading } = useDocumentStreamSrc(workspaceId, doc.id)
  const element = useRef<HTMLMediaElement | null>(null)
  // Browsers refuse to start sound on a page the user has not interacted with.
  const [blocked, setBlocked] = useState(false)
  const lastSaved = useRef(0)
  const { position: startAt, save } = resume
  const ready = !!src && startAt !== null

  useEffect(() => {
    if (!ready || !autoplay) return
    element.current?.play().then(() => setBlocked(false)).catch(() => setBlocked(true))
  }, [ready, autoplay])

  // Leaving the track (next one, canvas closed) keeps where it stopped.
  const saveRef = useRef(save)
  useEffect(() => { saveRef.current = save }, [save])
  // A layout effect: its cleanup runs while the element is still attached.
  useLayoutEffect(() => {
    const el = element
    return () => { if (el.current && el.current.currentTime > 0) saveRef.current(el.current.currentTime, el.current.duration) }
  }, [])

  if (error) return <p className="p-2 text-sm text-destructive">{error}</p>
  if (loading || !ready) return <p className="p-2 text-sm text-muted-foreground">Loading…</p>
  const report = (el: HTMLMediaElement) => { lastSaved.current = Date.now(); save(el.currentTime, el.duration) }
  const shared = {
    src: src ?? undefined,
    controls: true,
    preload: 'metadata' as const,
    onPlay: () => setBlocked(false),
    onLoadedMetadata: (e: { currentTarget: HTMLMediaElement }) => { if (startAt) e.currentTarget.currentTime = startAt },
    onTimeUpdate: (e: { currentTarget: HTMLMediaElement }) => {
      if (!e.currentTarget.paused && Date.now() - lastSaved.current >= POSITION_SAVE_MS) report(e.currentTarget)
    },
    onPause: (e: { currentTarget: HTMLMediaElement }) => report(e.currentTarget),
    onSeeked: (e: { currentTarget: HTMLMediaElement }) => report(e.currentTarget),
    onEnded: (e: { currentTarget: HTMLMediaElement }) => { report(e.currentTarget); onEnded() },
  }
  return (
    <div className="space-y-2">
      {kind === 'audio'
        ? <audio ref={(el) => { element.current = el }} {...shared} className="w-full" />
        : <video ref={(el) => { element.current = el }} {...shared} className="max-h-full w-full rounded bg-black" />}
      {blocked && (
        <button
          type="button"
          onClick={() => { void element.current?.play() }}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground"
        >
          <Play className="h-4 w-4" /> Play (the browser blocked autoplay)
        </button>
      )}
    </div>
  )
}

// Resume positions live on the canvas layer, so a file paused on one screen
// continues from there on another. A public share neither reads nor writes them.
function usePlayback(canvas: WidgetProps['canvas']) {
  const { workspaceId, layerId, treeName, interactive } = canvas
  const enabled = interactive !== false
  const [positions, setPositions] = useState<Record<string, number> | null>(enabled ? null : {})

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    getCanvasPlayback(workspaceId, layerId, treeName)
      .then(playback => Object.fromEntries(Object.entries(playback).map(([id, entry]) => [id, entry.position])))
      .catch(() => ({}))
      .then((loaded) => { if (!cancelled) setPositions(loaded) })
    return () => { cancelled = true }
  }, [enabled, workspaceId, layerId, treeName])

  const save = useCallback((documentId: number, position: number, duration: number) => {
    if (!enabled) return
    setPositions(previous => ({ ...(previous ?? {}), [documentId]: position }))
    // A viewer without write access to the workspace simply keeps no position.
    saveCanvasPlayback(workspaceId, layerId, treeName, documentId, position, duration).catch(() => {})
  }, [enabled, workspaceId, layerId, treeName])

  return { positions, save }
}

function YouTubePlayer({ doc, autoplay }: { doc: Document; autoplay: boolean }) {
  const videoId = youTubeVideoId(String(doc.data?.url ?? doc.data?.uri ?? '')) || ''
  return (
    <div className="aspect-video w-full">
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}${autoplay ? '?autoplay=1' : ''}`}
        title={getDocumentDisplayInfo(doc).title}
        className="h-full w-full rounded border"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
      />
    </div>
  )
}

export function MediaPlayerWidget({ config, canvas }: WidgetProps) {
  const ids = useMemo(() => pickedIds(config), [config])
  const { documents, isLoading, error } = useWidgetDocuments(canvas, ids, PLAYABLE)
  const tracks = useMemo(
    () => documents.flatMap((doc) => { const kind = mediaKind(doc); return kind ? [{ doc, kind }] : [] }),
    [documents],
  )
  const autoplay = config.autoplay === true
  const wanted = Number.isInteger(config.documentId) ? config.documentId as number : null
  // The user's own choice; until they make one, the configured document plays.
  const [chosen, setChosen] = useState<number | null>(null)
  // A newly configured document (an agent picked another one) wins again.
  const [lastWanted, setLastWanted] = useState(wanted)
  if (wanted !== lastWanted) {
    setLastWanted(wanted)
    setChosen(null)
  }
  const index = Math.max(0, tracks.findIndex(t => t.doc.id === (chosen ?? wanted)))
  const current = tracks[index]
  const { positions, save } = usePlayback(canvas)
  const currentId = current?.doc.id
  const resume = useMemo<Resume>(() => ({
    position: positions === null || currentId === undefined ? null : positions[currentId] ?? 0,
    save: (position, duration) => { if (currentId !== undefined) save(currentId, position, duration) },
  }), [positions, currentId, save])

  if (isLoading) return <div className="p-1 text-xs text-muted-foreground">Loading…</div>
  if (error) return <div className="p-1 text-xs text-destructive">{error}</div>
  if (!current) {
    return (
      <div className="p-1 text-xs text-muted-foreground">
        {ids.length ? 'The picked documents are not playable.' : 'Nothing to play on this canvas.'} Audio and video files and YouTube links play here.
      </div>
    )
  }

  const step = (delta: number) => setChosen(tracks[(index + delta + tracks.length) % tracks.length].doc.id)
  // After a choice in the list the user has interacted, so playback may start.
  const start = autoplay || chosen !== null
  return (
    <div className="canvas-no-drag flex h-full min-h-0 flex-col gap-2">
      <div className="shrink-0">
        {current.kind === 'youtube'
          ? <YouTubePlayer key={current.doc.id} doc={current.doc} autoplay={start} />
          : <FilePlayer key={current.doc.id} workspaceId={canvas.workspaceId} doc={current.doc} kind={current.kind} autoplay={start} resume={resume}
              onEnded={() => { if (index < tracks.length - 1) step(1) }} />}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {tracks.length > 1 && (
          <button type="button" aria-label="Previous" onClick={() => step(-1)} className="rounded p-1 hover:bg-accent"><SkipBack className="h-4 w-4" /></button>
        )}
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{getDocumentDisplayInfo(current.doc).title}</span>
        {tracks.length > 1 && (
          <button type="button" aria-label="Next" onClick={() => step(1)} className="rounded p-1 hover:bg-accent"><SkipForward className="h-4 w-4" /></button>
        )}
      </div>
      {tracks.length > 1 && (
        <ul className="min-h-0 flex-1 overflow-y-auto text-sm">
          {tracks.map(({ doc, kind }, i) => {
            const Icon = KIND_ICON[kind]
            return (
              <li key={doc.id}>
                <button
                  type="button"
                  aria-current={i === index}
                  onClick={() => setChosen(doc.id)}
                  className={cn('flex w-full items-center gap-2 rounded px-1 py-1 text-left hover:bg-accent/50', i === index && 'bg-accent font-medium')}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{getDocumentDisplayInfo(doc).title}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

registerWidget({ type: 'media-player', icon: Music, component: MediaPlayerWidget })
