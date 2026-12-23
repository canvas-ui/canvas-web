import { API_URL } from '@/config/api'
import { api } from '@/lib/api'

export type CanvasRegion = 'side' | 'full'

/** A canvas as the hub placed it on a screen. */
export interface PlacedCanvas {
  workspaceId: string
  workspaceName: string
  tree: string
  layerId: string
  name: string
  label?: string
  color?: string | null
  path: string
  region: CanvasRegion
  since?: string
}

export interface ViewArea {
  width: number
  height: number
  pixelRatio: number
  orientation: 'portrait' | 'landscape'
  input: Array<'touch' | 'pointer' | 'keyboard' | 'voice'>
  audio: boolean
  visibility: 'foreground' | 'hidden'
}

export interface Screen {
  id: string
  name: string
  /** device/screen, e.g. workstation/screen0 */
  address: string
  device: { id: string; name: string; type: string | null; platform: string | null }
  online: boolean
  lastSeen: string | null
  viewArea: ViewArea | null
  canvas: PlacedCanvas | null
  revision: number
}

interface CanvasMenuEntry {
  id: string
  name: string
  label: string
  color: string | null
  workspaceId: string
  workspaceName: string
  workspaceColor: string | null
  address: string
}

export interface CanvasSummary extends CanvasMenuEntry {
  workspaceActive: true
  workspaceLabel: string
  description: string
  tree: string
  paths: string[]
  widgetCount: number
  shownOn: Array<{ screen: string; online: boolean; path: string; region: CanvasRegion }>
}

export interface ScreenCommand {
  id: string
  type: string
  state: 'requested' | 'delivered' | 'executed' | 'prepared' | 'failed' | 'expired'
  reason: string | null
}

const screenUrl = (screen: string) => `${API_URL}/screens/${encodeURIComponent(screen)}`

export const listScreens = async () => (await api.get<Screen[]>(`${API_URL}/screens`)) || []

export type MenuCanvas = CanvasSummary | (CanvasMenuEntry & { workspaceActive: false })

export const listCanvases = async () => (await api.get<MenuCanvas[]>(`${API_URL}/canvases?includeInactive=true`, { quiet: true })) || []

export const renameScreen = (screen: string, name: string) => api.patch<Screen>(screenUrl(screen), { name })

export const forgetScreen = (screen: string) => api.delete<unknown>(screenUrl(screen))

export function placeCanvas(screen: string, canvas: { workspace: string; canvas: string; tree?: string; path?: string; region?: CanvasRegion }) {
  return api.put<ScreenCommand>(`${screenUrl(screen)}/canvas`, canvas)
}

export const releaseCanvas = (screen: string) => api.delete<ScreenCommand>(`${screenUrl(screen)}/canvas`)

export interface PlaybackEntry {
  position: number
  duration: number | null
  updatedAt: string
}

const playbackUrl = (workspace: string, canvas: string, tree: string) =>
  `${API_URL}/workspaces/${encodeURIComponent(workspace)}/canvases/${encodeURIComponent(canvas)}`
  + `?tree=${encodeURIComponent(tree)}`

/** Where the user stopped in each file played on a canvas, by document id. */
export async function getCanvasPlayback(workspace: string, canvas: string, tree: string): Promise<Record<string, PlaybackEntry>> {
  const detail = await api.get<{ playback?: Record<string, PlaybackEntry> }>(playbackUrl(workspace, canvas, tree), { quiet: true })
  return detail?.playback ?? {}
}

export async function saveCanvasPlayback(
  workspace: string, canvas: string, tree: string, documentId: number, position: number, duration?: number,
): Promise<void> {
  const [base, query] = playbackUrl(workspace, canvas, tree).split('?')
  await api.put(`${base}/playback/${documentId}?${query}`, { position, ...(duration && Number.isFinite(duration) ? { duration } : {}) }, { quiet: true })
}
