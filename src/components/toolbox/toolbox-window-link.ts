/**
 * The toolbox in its own window, paired with the window that opened it.
 *
 * The opener ("host") keeps the toolbox data: the page it shows decides the
 * active workspace, path, canvas or context, and its filters drive its
 * document list. The toolbox window mirrors that data and sends every data
 * action back to the host, which runs it on its own toolbox. Tabs, applets
 * and agent chat stay local to the toolbox window. Navigation asked for in
 * the toolbox window happens in the host.
 *
 * Messages are window.postMessage between the two windows, same origin only.
 * The toolbox window says hello every few seconds, so a reloaded host picks
 * it up again.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ToolboxContextValue, ToolboxState } from './toolbox-context'

const CHANNEL = 'canvas-toolbox-window'
const WINDOW_NAME_PREFIX = 'canvas-toolbox-'
const HELLO_INTERVAL_MS = 3000

/** Toolbox actions the toolbox window runs on the host. */
export const HOST_ACTIONS = [
  'setFilters', 'setFeatureToggle', 'setFeatureMode', 'clearFilters', 'setTimelineFilter', 'setGeoBBox',
  'setLensGps', 'setLensIds', 'setGeoSelection', 'setSort', 'setLiveEnabled', 'saveFilters',
  'deleteBitmap', 'deleteDataset', 'createTimeline', 'deleteTimeline', 'refreshTimelines',
  'openAdd', 'openAddPicker', 'openAddRelated', 'closeAdd', 'setAddModal', 'openEdit',
] as const satisfies ReadonlyArray<keyof ToolboxContextValue>
export type HostAction = typeof HOST_ACTIONS[number]

/** State fields that belong to the window showing the toolbox, never mirrored. */
const LOCAL_STATE_KEYS = ['t1Open', 't1View', 'toolsTab', 'appsAppletId', 't2Open', 't2AgentId'] as const satisfies ReadonlyArray<keyof ToolboxState>
type LocalStateKey = typeof LOCAL_STATE_KEYS[number]
export type MirroredState = Omit<ToolboxState, LocalStateKey>

interface HostSnapshot {
  state: MirroredState
  agentView: ToolboxContextValue['agentView']
  hasActiveFilters: boolean
}

type LinkMessage =
  | { channel: typeof CHANNEL; type: 'hello' }
  | { channel: typeof CHANNEL; type: 'snapshot'; snapshot: HostSnapshot }
  | { channel: typeof CHANNEL; type: 'call'; id: number; name: HostAction; args: unknown[] }
  | { channel: typeof CHANNEL; type: 'result'; id: number; ok: boolean; value?: unknown; error?: string }
  | { channel: typeof CHANNEL; type: 'navigate'; to: string }
  | { channel: typeof CHANNEL; type: 'bye' }

const isLinkMessage = (event: MessageEvent): event is MessageEvent<LinkMessage> =>
  event.origin === window.location.origin && (event.data as { channel?: string } | null)?.channel === CHANNEL

type Outgoing = LinkMessage extends infer M ? M extends LinkMessage ? Omit<M, 'channel'> : never : never

const post = (target: Window, message: Outgoing) => {
  try { target.postMessage({ channel: CHANNEL, ...message }, window.location.origin) } catch { /* window gone */ }
}

const mirrored = (state: ToolboxState): MirroredState => {
  const copy: Partial<ToolboxState> = { ...state }
  for (const key of LOCAL_STATE_KEYS) delete copy[key]
  return copy as MirroredState
}

/** This document is a toolbox window opened by {@link openToolboxWindow}. */
export const isToolboxWindow = () => window.name.startsWith(WINDOW_NAME_PREFIX)

// One toolbox window per host window: the name is unique to this page.
const hostWindowName = `${WINDOW_NAME_PREFIX}${crypto.randomUUID()}`

/** Open (or bring forward) this window's toolbox window on the given tab. */
export function openToolboxWindow(view: string | null, width: number) {
  const height = Math.min(window.outerHeight || 900, screen.availHeight || 900)
  const left = Math.max(0, (window.screenX || 0) + (window.outerWidth || 1200) - width)
  const top = window.screenY || 0
  const url = `/toolbox${view ? `?view=${encodeURIComponent(view)}` : ''}`
  const opened = window.open(url, hostWindowName, `popup,width=${Math.round(width)},height=${height},left=${left},top=${top}`)
  opened?.focus()
  return opened !== null
}

/**
 * Host side: answer toolbox windows opened from here. Sends the toolbox data
 * whenever it changes and runs the actions they send.
 */
export function useToolboxWindowHost(value: ToolboxContextValue | null, onNavigate: (to: string) => void) {
  const peers = useRef(new Set<Window>())
  const valueRef = useRef(value)
  useEffect(() => { valueRef.current = value })
  const navigateRef = useRef(onNavigate)
  useEffect(() => { navigateRef.current = onNavigate })

  const snapshot = useCallback((): HostSnapshot | null => {
    const current = valueRef.current
    return current ? { state: mirrored(current.state), agentView: current.agentView, hasActiveFilters: current.hasActiveFilters } : null
  }, [])

  const enabled = value !== null
  useEffect(() => {
    if (!enabled) return
    const onMessage = (event: MessageEvent) => {
      if (!isLinkMessage(event) || !event.source) return
      const source = event.source as Window
      const message = event.data
      if (message.type === 'bye') { peers.current.delete(source); return }
      if (message.type === 'hello') {
        if (!peers.current.has(source)) {
          peers.current.add(source)
          const current = snapshot()
          if (current) post(source, { type: 'snapshot', snapshot: current })
        }
        return
      }
      if (message.type === 'navigate') { navigateRef.current(message.to); return }
      if (message.type !== 'call') return
      const action = HOST_ACTIONS.includes(message.name) ? valueRef.current?.[message.name] as ((...args: unknown[]) => unknown) | undefined : undefined
      if (!action) { post(source, { type: 'result', id: message.id, ok: false, error: `Unknown toolbox action: ${message.name}` }); return }
      Promise.resolve()
        .then(() => action(...message.args))
        .then(result => post(source, { type: 'result', id: message.id, ok: true, value: result }))
        .catch((error: unknown) => post(source, { type: 'result', id: message.id, ok: false, error: error instanceof Error ? error.message : String(error) }))
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [enabled, snapshot])

  const state = value?.state
  const agentView = value?.agentView
  useEffect(() => {
    if (!enabled || peers.current.size === 0) return
    const current = snapshot()
    if (!current) return
    for (const peer of [...peers.current]) {
      if (peer.closed) peers.current.delete(peer)
      else post(peer, { type: 'snapshot', snapshot: current })
    }
  }, [enabled, state, agentView, snapshot])
}

export interface ToolboxWindowRemote {
  snapshot: HostSnapshot | null
  /** The host window is gone (closed, or navigated off the app). */
  hostClosed: boolean
  call: (name: HostAction, args: unknown[]) => Promise<unknown>
}

/** Toolbox-window side: mirror the host's toolbox data and run actions there. */
export function useToolboxWindowRemote(enabled: boolean): ToolboxWindowRemote {
  const [snapshot, setSnapshot] = useState<HostSnapshot | null>(null)
  const [hostClosed, setHostClosed] = useState(false)
  const pending = useRef(new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>())
  const nextId = useRef(1)

  useEffect(() => {
    if (!enabled) return
    const host = window.opener as Window | null
    const onMessage = (event: MessageEvent) => {
      if (!isLinkMessage(event) || event.source !== host) return
      const message = event.data
      if (message.type === 'snapshot') { setSnapshot(message.snapshot); setHostClosed(false) }
      else if (message.type === 'result') {
        const waiting = pending.current.get(message.id)
        if (!waiting) return
        pending.current.delete(message.id)
        if (message.ok) waiting.resolve(message.value)
        else waiting.reject(new Error(message.error || 'Toolbox action failed'))
      }
    }
    window.addEventListener('message', onMessage)
    const hello = () => {
      if (!host || host.closed) { setHostClosed(true); return }
      post(host, { type: 'hello' })
    }
    hello()
    const timer = window.setInterval(hello, HELLO_INTERVAL_MS)
    const bye = () => { if (host && !host.closed) post(host, { type: 'bye' }) }
    window.addEventListener('pagehide', bye)
    return () => {
      window.removeEventListener('message', onMessage)
      window.removeEventListener('pagehide', bye)
      window.clearInterval(timer)
    }
  }, [enabled])

  const call = useCallback((name: HostAction, args: unknown[]) => {
    const host = window.opener as Window | null
    if (!host || host.closed) return Promise.reject(new Error('The window this toolbox belongs to is closed'))
    const id = nextId.current++
    return new Promise<unknown>((resolve, reject) => {
      pending.current.set(id, { resolve, reject })
      post(host, { type: 'call', id, name, args })
    })
  }, [])

  return { snapshot, hostClosed, call }
}

/** From a toolbox window: show `to` in the window that opened it. */
export function navigateOpener(to: string) {
  const host = window.opener as Window | null
  if (!host || host.closed) return
  post(host, { type: 'navigate', to })
  host.focus()
}
