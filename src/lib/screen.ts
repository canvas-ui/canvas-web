// This tab as a screen of the user's device.
//
// A device is this browser profile (id in localStorage, shared by its tabs and
// the installed PWA); a screen is this tab (id in sessionStorage, so it
// survives a reload). The screen registers with the hub over the socket and
// then shows what the hub places on it: one canvas, beside or over the page.
// A canvas the user merely opens to the side is a local preview that the hub
// never hears of; pinning it makes it a placement, which survives navigation
// and reloads and which agents and other devices can see and change.
//
// Protocol: canvas-server src/transports/websocket/channels/screen.js.

import { useSyncExternalStore } from 'react'
import socketService from '@/lib/socket'
import { placeCanvas, releaseCanvas, type CanvasRegion, type PlacedCanvas, type ViewArea } from '@/services/screens'

/** What the side pane shows: a canvas by address. */
export interface SideCanvas {
  /** How the workspace is addressed in requests and URLs: its id once placed, else what the opener used. */
  workspace: string
  workspaceName: string
  tree: string
  path: string
  name: string
  label?: string
  region: CanvasRegion
  pinned: boolean
}

export interface ScreenSnapshot {
  /** Registered with the hub; null while offline or signed out. */
  screen: { id: string; name: string; address: string } | null
  canvas: SideCanvas | null
}

export interface IncomingCommand {
  id: string
  type: string
  args: Record<string, unknown>
}
export type CommandOutcome = { state: 'executed' | 'prepared' | 'failed'; reason?: string }
type CommandExecutor = (command: IncomingCommand) => CommandOutcome | Promise<CommandOutcome>

const DEVICE_KEY = 'canvas:deviceId'
const SCREEN_KEY = 'canvas:screenId'
const HANDLED_KEY = 'canvas:screenCommands'
const HANDLED_KEPT = 50

let snapshot: ScreenSnapshot = { screen: null, canvas: null }
let placed: PlacedCanvas | null = null
let preview: SideCanvas | null = null
let revision = 0
let appliedRevision = -1
let executor: CommandExecutor | null = null
let started = false
let screenId: string | null = null
const listeners = new Set<() => void>()

function publish(screen = snapshot.screen) {
  const canvas: SideCanvas | null = placed
    ? { workspace: placed.workspaceId, workspaceName: placed.workspaceName, tree: placed.tree, path: placed.path, name: placed.name, label: placed.label, region: placed.region, pinned: true }
    : preview
  snapshot = { screen, canvas }
  listeners.forEach(listener => listener())
}

const newId = () => crypto.randomUUID().replace(/-/g, '')

function stored(storage: Storage, key: string): string {
  try {
    const existing = storage.getItem(key)
    if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) return existing
    const created = newId()
    storage.setItem(key, created)
    return created
  } catch {
    return newId()
  }
}

// A duplicated tab and a Ctrl+N window start with a copy of sessionStorage, and
// with it the screen id of the tab they came from. The older tab answers the
// claim and the newcomer takes a fresh id.
function claimScreenId(): Promise<string> {
  const id = stored(sessionStorage, SCREEN_KEY)
  if (typeof BroadcastChannel === 'undefined') return Promise.resolve(id)
  const channel = new BroadcastChannel('canvas:screens')
  const nonce = newId()
  return new Promise((resolve) => {
    let mine = id
    const settle = setTimeout(() => resolve(mine), 150)
    channel.onmessage = (event: MessageEvent<{ type: string; id: string; nonce: string }>) => {
      const message = event.data
      if (message?.type === 'claim' && message.id === mine && message.nonce !== nonce) {
        channel.postMessage({ type: 'taken', id: mine, nonce: message.nonce })
      } else if (message?.type === 'taken' && message.nonce === nonce && message.id === mine) {
        mine = newId()
        try { sessionStorage.setItem(SCREEN_KEY, mine) } catch { /* in-memory id only */ }
        clearTimeout(settle)
        resolve(mine)
      }
    }
    channel.postMessage({ type: 'claim', id, nonce })
  })
}

function viewArea(): ViewArea {
  const media = (query: string) => typeof matchMedia === 'function' && matchMedia(query).matches
  const input: ViewArea['input'] = []
  if (media('(any-pointer: coarse)')) input.push('touch')
  if (media('(any-pointer: fine)')) input.push('pointer', 'keyboard')
  return {
    width: window.innerWidth,
    height: window.innerHeight,
    pixelRatio: window.devicePixelRatio || 1,
    orientation: window.innerHeight > window.innerWidth ? 'portrait' : 'landscape',
    input,
    audio: true,
    visibility: document.visibilityState === 'hidden' ? 'hidden' : 'foreground',
  }
}

function deviceInfo() {
  const agent = navigator.userAgent
  const browser = /Firefox\//.test(agent) ? 'firefox' : /Edg\//.test(agent) ? 'edge' : /Chrome\//.test(agent) ? 'chrome' : /Safari\//.test(agent) ? 'safari' : 'browser'
  const system = /Android/.test(agent) ? 'android' : /iPhone|iPad/.test(agent) ? 'ios' : /Windows/.test(agent) ? 'windows' : /Mac OS X/.test(agent) ? 'mac' : /Linux/.test(agent) ? 'linux' : 'device'
  const installed = typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches
  return { name: `${system}-${browser}`, platform: system, type: installed ? 'pwa' : 'browser' }
}

function handled(): Record<string, CommandOutcome> {
  try { return JSON.parse(sessionStorage.getItem(HANDLED_KEY) || '{}') as Record<string, CommandOutcome> }
  catch { return {} }
}

function remember(id: string, outcome: CommandOutcome) {
  const entries = Object.entries({ ...handled(), [id]: outcome }).slice(-HANDLED_KEPT)
  try { sessionStorage.setItem(HANDLED_KEY, JSON.stringify(Object.fromEntries(entries))) } catch { /* dedupe lasts this page only */ }
}

// A command is redelivered after a reconnect until it is answered, so it runs
// once per id and a repeat only gets the earlier answer again.
async function runCommand(command: IncomingCommand) {
  let outcome = handled()[command.id]
  if (!outcome) {
    try {
      outcome = executor ? await executor(command) : { state: 'failed', reason: 'This screen cannot run commands' }
    } catch (error) {
      outcome = { state: 'failed', reason: error instanceof Error ? error.message : 'Command failed' }
    }
    remember(command.id, outcome)
  }
  socketService.emit('screen.command.result', { id: command.id, ...outcome })
}

function applyState(state: { revision: number; canvas: PlacedCanvas | null }) {
  revision = state.revision
  placed = state.canvas
  if (placed) preview = null
  publish()
  // An empty screen has nothing to resolve; a placed canvas is confirmed by the
  // pane once it rendered or could not (confirmPlacement).
  if (!placed) confirmPlacement()
}

async function register() {
  if (!socketService.isConnected()) return
  screenId ??= await claimScreenId()
  try {
    const result = await socketService.request<{
      screen: { id: string; name: string; address: string }
      state: { revision: number; canvas: PlacedCanvas | null }
      commands: IncomingCommand[]
    }>('screen.register', { deviceId: stored(localStorage, DEVICE_KEY), device: deviceInfo(), screenId, viewArea: viewArea() })
    appliedRevision = -1
    publish({ id: result.screen.id, name: result.screen.name, address: result.screen.address })
    applyState(result.state)
    for (const command of result.commands) await runCommand(command)
  } catch (error) {
    // Another device's tab cannot hold this id: take a new one and try once more.
    if ((error as { code?: string })?.code === 'SCREEN_ID_TAKEN') {
      const fresh = newId()
      screenId = fresh
      try { sessionStorage.setItem(SCREEN_KEY, fresh) } catch { /* in-memory id only */ }
      void register()
    }
  }
}

/** Register this tab as a screen and keep it registered across reconnects. Safe to call again. */
export function startScreen() {
  if (started) return
  started = true
  socketService.on('connect', () => { void register() })
  socketService.on('disconnect', () => publish(null))
  socketService.on('screen.state', ((state: { revision: number; canvas: PlacedCanvas | null }) => applyState(state)) as never)
  socketService.on('screen.command', ((command: IncomingCommand) => { void runCommand(command) }) as never)
  socketService.on('screen.renamed', (({ name }: { name: string }) => {
    if (snapshot.screen) publish({ ...snapshot.screen, name, address: `${snapshot.screen.address.split('/')[0]}/${name}` })
  }) as never)

  let timer: ReturnType<typeof setTimeout> | undefined
  const report = () => {
    clearTimeout(timer)
    timer = setTimeout(() => { if (snapshot.screen) socketService.emit('screen.update', { viewArea: viewArea() }) }, 500)
  }
  window.addEventListener('resize', report)
  document.addEventListener('visibilitychange', report)
  void register()
}

/** The pane showing the placed canvas reports that it is on screen, or why it is not. */
export function confirmPlacement(error?: string) {
  if (!snapshot.screen || appliedRevision === revision) return
  appliedRevision = revision
  socketService.emit('screen.state.applied', { revision, ...(error ? { error } : {}) })
}

/** How commands sent to this screen are carried out (the shell supplies navigation). */
export function setCommandExecutor(next: CommandExecutor | null) {
  executor = next
}

/** Open a preview for this location, or replace this screen’s pinned canvas. */
export function openCanvasToSide(canvas: { workspace: string; workspaceName?: string; tree: string; path: string; label?: string }) {
  const name = canvas.path.split('/').filter(Boolean).pop() ?? canvas.path
  if (placed && [placed.workspaceId, placed.workspaceName].includes(canvas.workspace) && placed.tree === canvas.tree && placed.path === canvas.path) return
  if (placed) {
    // A pinned canvas is replaced in place: the slot stays pinned.
    void placeCanvas(requireScreen(), { workspace: canvas.workspace, canvas: name, tree: canvas.tree, path: canvas.path, region: placed.region })
    return
  }
  preview = { ...canvas, workspaceName: canvas.workspaceName ?? canvas.workspace, name, region: 'side', pinned: false }
  publish()
}

function requireScreen(): string {
  if (!snapshot.screen) throw new Error('This screen is not connected to the server')
  return snapshot.screen.id
}

/** Pin or unpin the side canvas. Pinned, it is a placement the hub keeps for this screen. */
export async function setSideCanvasPinned(pinned: boolean) {
  const canvas = snapshot.canvas
  if (!canvas || canvas.pinned === pinned) return
  if (pinned) {
    await placeCanvas(requireScreen(), { workspace: canvas.workspace, canvas: canvas.name, tree: canvas.tree, path: canvas.path, region: canvas.region })
  } else {
    preview = { ...canvas, pinned: false }
    await releaseCanvas(requireScreen())
  }
}

export async function setSideCanvasRegion(region: CanvasRegion) {
  const canvas = snapshot.canvas
  if (!canvas || canvas.region === region) return
  if (canvas.pinned) await placeCanvas(requireScreen(), { workspace: canvas.workspace, canvas: canvas.name, tree: canvas.tree, path: canvas.path, region })
  else { preview = { ...canvas, region }; publish() }
}

export async function closeSideCanvas() {
  const canvas = snapshot.canvas
  if (!canvas) return
  preview = null
  if (canvas.pinned) await releaseCanvas(requireScreen())
  else publish()
}

/** A screen placement takes precedence over previews remembered by the tree. */
export function navigateSidePreview(visit: (open: SideCanvas | null) => SideCanvas | null) {
  if (placed) return
  const next = visit(preview)
  if (preview === next) return
  preview = next
  publish()
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const empty: ScreenSnapshot = { screen: null, canvas: null }

export function useScreen(): ScreenSnapshot {
  return useSyncExternalStore(subscribe, () => snapshot, () => empty)
}
