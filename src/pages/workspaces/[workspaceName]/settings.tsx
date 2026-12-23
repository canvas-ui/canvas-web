import { WorkspaceTreesPanel } from '@/components/workspace/workspace-trees-panel'
import { WorkspaceBackupsPanel } from '@/components/workspace/workspace-backups-panel'
import { WorkspaceManifestPanel } from '@/components/workspace/workspace-manifest-panel'
import { dbJobLabel, dbJobSummary, followDbMaintenance, getDbMaintenance, isDbJobActive, startDbMaintenance, type DbMaintenanceAction, type DbMaintenanceJob } from '@/services/db-maintenance'
import { StorageSettingsPanel } from '@/components/workspace/storage-settings-panel'
import { Switch } from '@/components/ui/switch'
import { WorkspaceProtectionPanel } from '@/components/workspace/protection-panel'
import { canManageWorkspace } from '@/lib/workspace-access'
import { useMenu } from '@/components/shell/use-menu'
import { useIsMobile } from '@/hooks/use-mobile'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Copy, Database, ExternalLink, HardDrive, RefreshCw, Server, Trash2, Unlink, Activity, Monitor, Link2, Check, X as XIcon, Pencil } from 'lucide-react'
import { Icon } from '@iconify/react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { LayerIconPicker } from '@/components/menu/shared/LayerIconPicker'
import { DEFAULT_WORKSPACE_ICON, type LayerStyle } from '@/lib/layer-style'
import { DefaultFoldersPicker } from '@/components/workspaces/DefaultFoldersPicker'
import { createDefaultFolders, useFolderSelection } from '@/components/workspaces/default-folders'
import { PageHeader } from '@/components/common/page-header'
import { WORKSPACE_SETTINGS_SECTIONS, resolveWorkspaceSettingsTab, type WorkspaceSettingsTab } from '@/lib/settings-sections'
import { spaceLabel } from '@/lib/search-labels'
import { CaptureSettingsPanel } from '@/components/workspace/capture-settings-panel'
import { InferdSettingsPanel } from '@/components/workspace/inferd-settings-panel'
import { AutomationPanel } from '@/components/workspace/automation-panel'
import { AUTOMATION_TABS } from '@/lib/automation-links'
import type { RulePrefill } from '@/services/hooks'
import { SyncPanel } from '@/components/workspace/sync-panel'
import { ConnectorsSection } from '@/components/settings/ConnectorsSection'
import { ImapMailboxesPanel } from '@/components/workspace/imap-mailboxes-panel'
import { TokenManager } from '@/components/workspace/token-manager'
import { MembersManager } from '@/components/workspace/members-manager'
import { useToast } from '@/components/ui/use-toast'
import { isQueryDebugEnabled, setQueryDebugEnabled } from '@/lib/query-debug'
import { generateNiceRandomHexColor, visibleAccentColor } from '@/utils/color'
import {
  disableWorkspaceService,
  enableWorkspaceService,
  listBackends,
  getWorkspaceDbStats,
  setWorkspaceSearchTuning,
  getWorkspaceServicesStatus,
  listWorkspaceShares,
  listWorkspaces,
  removeWorkspace,
  revokeWorkspacePublicCanvasShare,
  updateWorkspace,
  getWorkspaceDiskUsage,
  invalidateWorkspaceTreeCache,
  formatBytes,
  type Backend,
  type WorkspaceDiskUsage,
  type WorkspaceDbStats,
  type WorkspacePublicCanvasShare,
  type WorkspaceServicesStatus,
} from '@/services/workspace'
import { WorkspacePortabilitySection } from '@/components/workspace/portability-panel'
import {
  listDevices,
  listWorkspaceDevices,
  linkWorkspaceDevice,
  unlinkWorkspaceDevice,
  updateDevice,
  type Device,
  type WorkspaceDevice,
} from '@/services/devices'

type SettingsTab = WorkspaceSettingsTab
type ServiceId = 'dotfiles' | 'git' | 'home' | 'webdav' | 'imap' | 'imapSync'

const SERVICE_ITEMS: Array<{ id: ServiceId; title: string; description: string }> = [
  { id: 'git', title: 'Git', description: 'Git-backed dotfile access.' },
  { id: 'webdav', title: 'WebDAV', description: 'Mountable access to the workspace home backend.' },
  { id: 'imapSync', title: 'IMAP Sync Worker', description: 'Background mailbox polling and ingestion.' },
]

// On-demand on-disk size of the whole workspace root with a per-directory
// breakdown — the number a future export/sync needs to plan around.
function WorkspaceUsageSection({ workspaceId }: { workspaceId: string }) {
  const [usage, setUsage] = useState<WorkspaceDiskUsage | null>(null)
  const [busy, setBusy] = useState(false)
  const { showToast } = useToast()

  const compute = async () => {
    setBusy(true)
    try {
      setUsage(await getWorkspaceDiskUsage(workspaceId))
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to compute workspace size', variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded-lg border p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold">Disk usage</h2>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Total on-disk size of this workspace (index, blobs, home, cache): what an export or sync would move.
            Computed on demand; may take a while on large workspaces.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {usage && <span className="text-sm font-semibold">{formatBytes(usage.bytes)}</span>}
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={compute}>
            <RefreshCw className={`mr-2 h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
            {busy ? 'Calculating…' : usage ? 'Recalculate' : 'Calculate size'}
          </Button>
        </div>
      </div>
      {usage && (
        <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 border-t pt-3 sm:grid-cols-3">
          {Object.entries(usage.breakdown)
            .sort(([, a], [, b]) => b - a)
            .map(([dir, bytes]) => (
              <div key={dir} className="flex items-baseline justify-between gap-2 text-xs">
                <span className="truncate font-mono text-muted-foreground">{dir}</span>
                <span>{formatBytes(bytes)}</span>
              </div>
            ))}
        </div>
      )}
    </section>
  )
}

function DeviceRow({
  device,
  linked,
  busy,
  onLink,
  onUnlink,
  onUpdate,
}: {
  device: Device
  linked: boolean
  busy: boolean
  onLink: () => void
  onUnlink: () => void
  onUpdate: (patch: { name?: string; description?: string }) => void
}) {
  const [editing, setEditing] = useState(false)
  const [editName, setEditName] = useState(device.name)
  const [editDesc, setEditDesc] = useState(device.description ?? '')

  const commitEdit = () => {
    if (editName.trim() && (editName !== device.name || editDesc !== (device.description ?? ''))) {
      onUpdate({ name: editName.trim(), description: editDesc.trim() || undefined })
    }
    setEditing(false)
  }

  const cancelEdit = () => {
    setEditName(device.name)
    setEditDesc(device.description ?? '')
    setEditing(false)
  }

  return (
    <section className="rounded-lg border p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <Monitor className="h-4 w-4 text-muted-foreground mt-0.5 shrink-0" />
          <div className="min-w-0">
            {editing ? (
              <div className="space-y-2">
                <Input
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  className="h-7 text-sm"
                  placeholder="Device name"
                  autoFocus
                  onKeyDown={e => { if (e.key === 'Enter') commitEdit(); if (e.key === 'Escape') cancelEdit() }}
                />
                <Input
                  value={editDesc}
                  onChange={e => setEditDesc(e.target.value)}
                  className="h-7 text-xs"
                  placeholder="Description (optional)"
                  onKeyDown={e => { if (e.key === 'Enter') commitEdit(); if (e.key === 'Escape') cancelEdit() }}
                />
              </div>
            ) : (
              <>
                <div className="text-sm font-medium">{device.name}</div>
                {device.description && <div className="text-xs text-muted-foreground mt-0.5">{device.description}</div>}
              </>
            )}
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground font-mono">
              <span>{device.deviceId}</span>
              {device.platform && <span>{device.platform}</span>}
              {device.arch && <span>{device.arch}</span>}
              {device.type && <span>{device.type}</span>}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {editing ? (
            <>
              <Button type="button" variant="outline" size="sm" onClick={commitEdit} disabled={!editName.trim()}>
                <Check className="h-3.5 w-3.5" />
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={cancelEdit}>
                <XIcon className="h-3.5 w-3.5" />
              </Button>
            </>
          ) : (
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)} title="Edit name/description">
              <Pencil className="h-3.5 w-3.5" />
            </Button>
          )}
          {linked ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={onUnlink}
              className="text-destructive hover:text-destructive"
              title="Remove from workspace"
            >
              <Unlink className="h-3.5 w-3.5" />
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={onLink}
              title="Link to workspace"
            >
              <Link2 className="h-3.5 w-3.5" />
            </Button>
          )}
          {linked && (
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">linked</span>
          )}
        </div>
      </div>
    </section>
  )
}

function DevicesTab({
  allDevices,
  linkedDevices,
  isLoading,
  deviceBusy,
  onRefresh,
  onLink,
  onUnlink,
  onUpdate,
}: {
  allDevices: Device[]
  linkedDevices: WorkspaceDevice[]
  isLoading: boolean
  deviceBusy: string | null
  onRefresh: () => void
  onLink: (deviceId: string) => void
  onUnlink: (deviceId: string) => void
  onUpdate: (deviceId: string, patch: { name?: string; description?: string }) => void
}) {
  const linkedIds = new Set(linkedDevices.map(d => d.deviceId))

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <RefreshCw className="h-4 w-4 animate-spin" />
        Loading devices…
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">
          {linkedIds.size} of {allDevices.length} registered device{allDevices.length !== 1 ? 's' : ''} linked to this workspace.
        </p>
        <Button type="button" variant="outline" size="sm" onClick={onRefresh} disabled={isLoading}>
          <RefreshCw className="mr-2 h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      {allDevices.length === 0 ? (
        <div className="rounded-md border p-4 text-sm text-muted-foreground">
          No devices registered. Devices register themselves on first connection via <span className="font-mono">POST /auth/devices/register</span>.
        </div>
      ) : (
        <div className="space-y-2">
          {allDevices.map(device => (
            <DeviceRow
              key={device.deviceId}
              device={device}
              linked={linkedIds.has(device.deviceId)}
              busy={deviceBusy === device.deviceId}
              onLink={() => onLink(device.deviceId)}
              onUnlink={() => onUnlink(device.deviceId)}
              onUpdate={(patch) => onUpdate(device.deviceId, patch)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function StatRow({ label, value, mono = false }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 border-b last:border-0">
      <span className="text-xs text-muted-foreground shrink-0">{label}</span>
      <span className={`text-xs text-right ${mono ? 'font-mono' : ''}`}>{value ?? '—'}</span>
    </div>
  )
}

// Live search tuning (applied without restart, persisted to workspace.json):
// - Image relevance floor: cosine distance cap (0=identical, smaller=stricter).
//   Lower it if unrelated photos leak into results; raise it if relevant photos
//   are missing. Empty = no floor (legacy top-K).
// - Fusion weights: how much each signal counts in hybrid ranking (RRF).
//   fts = lexical (filenames/content), dense = text semantics, image = photo
//   matches. Equal fts/image treats a matching photo like a matching document.
function SearchTuning({ workspaceName, current, weights, floorMode: initialFloorMode, relativeMargin, onDone }: {
  workspaceName: string
  current: number | null | undefined
  weights: { fts?: number; dense?: number; image?: number } | undefined
  floorMode: 'relative' | 'absolute' | undefined
  relativeMargin: number | undefined
  onDone: () => void
}) {
  const [value, setValue] = useState<string>(current == null ? '' : String(current))
  const [floorMode, setFloorMode] = useState<'relative' | 'absolute'>(initialFloorMode ?? 'relative')
  const [margin, setMargin] = useState<string>(relativeMargin == null ? '0.035' : String(relativeMargin))
  const [wFts, setWFts] = useState<string>(weights?.fts == null ? '2' : String(weights.fts))
  const [wDense, setWDense] = useState<string>(weights?.dense == null ? '1' : String(weights.dense))
  const [wImage, setWImage] = useState<string>(weights?.image == null ? '2' : String(weights.image))
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [debugQueries, setDebugQueries] = useState(isQueryDebugEnabled)
  const save = async () => {
    setSaving(true)
    setMessage(null)
    try {
      const trimmed = value.trim()
      const imageMaxDistance = trimmed === '' ? null : Number(trimmed)
      if (imageMaxDistance !== null && !Number.isFinite(imageMaxDistance)) { setMessage('Enter a number (e.g. 0.74) or leave empty'); return }
      const parsedWeights = { fts: Number(wFts), dense: Number(wDense), image: Number(wImage) }
      if (Object.values(parsedWeights).some((v) => !Number.isFinite(v) || v < 0)) { setMessage('Weights must be numbers ≥ 0'); return }
      const parsedMargin = Number(margin.trim())
      if (floorMode === 'relative' && (!Number.isFinite(parsedMargin) || parsedMargin <= 0)) {
        setMessage('Window width must be a positive number (e.g. 0.035)'); return
      }
      await setWorkspaceSearchTuning(workspaceName, {
        imageMaxDistance,
        imageFloorMode: floorMode,
        ...(floorMode === 'relative' ? { imageRelativeMargin: parsedMargin } : {}),
        searchWeights: parsedWeights,
      })
      setMessage('Saved')
      onDone()
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Failed to save')
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="mt-3 space-y-3">
      <div className="space-y-1.5">
        <label className="text-xs text-muted-foreground">How photo relevance is decided</label>
        <select
          value={floorMode}
          onChange={(e) => setFloorMode(e.target.value as 'relative' | 'absolute')}
          className="h-8 rounded-md border border-input bg-transparent px-2 text-xs"
        >
          <option value="relative">Relative to the best match (recommended)</option>
          <option value="absolute">Absolute distance cutoff</option>
        </select>
        <p className="text-[11px] text-muted-foreground">
          Calibrate the ceiling for each model using both relevant and unrelated queries.
          CLIP ViT-B/32 starts at 0.74 and SigLIP base at 0.945. A saved workspace override
          stays in effect when you switch models.
        </p>
      </div>
      {floorMode === 'relative' && (
        <div className="space-y-1.5">
          <label className="text-xs text-muted-foreground">Window width (distance from the best match)</label>
          <Input value={margin} onChange={(e) => setMargin(e.target.value)} placeholder="0.035" className="h-8 w-28 font-mono text-xs" inputMode="decimal" />
          <p className="text-[11px] text-muted-foreground">
            Wider keeps photos that match your query only partly, which is what a photo matching
            TWO things (a snowy window) looks like, since it sits further from each one than a pure
            example does. Too wide and everything gets in.
          </p>
        </div>
      )}
      <div className="space-y-1.5">
        <label className="text-xs text-muted-foreground">
          {floorMode === 'relative' ? 'Hard ceiling (cosine distance, 0–2; blank = off)' : 'Image relevance floor (cosine distance, 0–2; blank = off)'}
        </label>
        <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder="0.74" className="h-8 w-28 font-mono text-xs" inputMode="decimal" />
        <p className="text-[11px] text-muted-foreground">
          {floorMode === 'relative'
            ? 'Nothing beyond this counts as a match however close it is to the best one. This is what lets a search of something you have no photos of come back empty. Without it, a relative window always returns its nearest photo.'
            : 'Lower = stricter (fewer, more-relevant photos); raise if relevant photos are missing.'}
        </p>
      </div>
      <div className="space-y-1.5">
        <label className="text-xs text-muted-foreground">Hybrid fusion weights (0 disables a signal)</label>
        {/* Three labelled numbers side by side overflowed a phone card, clipping
            the last one. Stack the label over the field and let them wrap. */}
        <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
          {([['lexical', wFts, setWFts], ['text semantic', wDense, setWDense], ['image', wImage, setWImage]] as const).map(([label, v, set]) => (
            <div key={label} className="space-y-1">
              <span className="block text-[11px] text-muted-foreground">{label}</span>
              <Input value={v} onChange={(e) => set(e.target.value)} className="h-8 w-16 font-mono text-xs" inputMode="decimal" />
            </div>
          ))}
        </div>
        <p className="text-[11px] text-muted-foreground">Ranking mix: lexical (filenames/content) · text semantics · photo matches. Equal lexical/image ranks a matching photo like a matching document.</p>
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
        {message && <span className="text-xs text-muted-foreground">{message}</span>}
      </div>
      <div className="space-y-1.5 border-t border-border pt-3">
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={debugQueries}
            onChange={(e) => { setQueryDebugEnabled(e.target.checked); setDebugQueries(e.target.checked) }}
          />
          <span>Debug query</span>
        </label>
        <p className="text-[11px] text-muted-foreground">
          Attaches the raw (unfloored) image distances to each search and shows them above the
          document list: the numbers this floor should be picked from. Local to this browser;
          costs a little extra work per query, so leave it off day to day.
        </p>
      </div>
    </div>
  )
}

// This workspace's inferd queue readout + pause/resume. Each workspace owns its
// own queue, so the pending count is genuinely this workspace's work and pausing
// leaves the others draining. Pausing quiets the CPU-heavy inference after the
// in-flight batch — the escape hatch while a big photo mount indexes. Enqueues
// keep accumulating; nothing is lost, and the durable gap ledger re-drives
// anything missed after a restart.
function DbStatsTab({
  stats,
  isLoading,
  onRefresh,
  workspaceName,
}: {
  stats: WorkspaceDbStats | null
  isLoading: boolean
  onRefresh: () => void
  workspaceName: string
}) {
  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <RefreshCw className="h-4 w-4 animate-spin" />
        Loading stats…
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">Index maintenance and counts from this workspace&apos;s database.</p>
        <Button type="button" variant="outline" size="sm" onClick={onRefresh} disabled={isLoading}>
          <RefreshCw className="mr-2 h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      <ReindexSection
        workspaceName={workspaceName}
        vectorSpaces={Object.keys(stats?.semantic?.vectorSpaces || {})}
        onDone={onRefresh}
      />

      {!stats ? (
        <div className="rounded-md border p-4 text-sm text-muted-foreground">No stats available.</div>
      ) : (
        <>
          <section className="rounded-lg border p-4">
            <div className="mb-3 flex items-center gap-2">
              <Database className="h-4 w-4 text-muted-foreground" />
              <h2 className="text-sm font-semibold">Document database</h2>
            </div>
            <StatRow label="Backend" value={stats.dbBackend} mono />
            <StatRow label="Status" value={stats.status} />
            <StatRow label="Path" value={stats.dbPath} mono />
            <StatRow label="Documents" value={stats.documentCount?.toLocaleString()} />
            <StatRow label="Metadata entries" value={stats.metadataCount?.toLocaleString()} />
            <StatRow label="Checksum index" value={stats.checksumIndexSize?.toLocaleString()} />
            <StatRow label="Bitmap store" value={stats.bitmapStoreSize?.toLocaleString()} />
            <StatRow label="Bitmap cache" value={stats.bitmapCacheSize?.toLocaleString()} />
            <StatRow label="Deleted (pending GC)" value={stats.deletedDocumentsCount?.toLocaleString()} />
          </section>

          {stats.fts && (
            <section className="rounded-lg border p-4">
              <div className="mb-3 flex items-center gap-2">
                <Activity className="h-4 w-4 text-muted-foreground" />
                <h2 className="text-sm font-semibold">Word search index</h2>
              </div>
              {'ready' in stats.fts && (
                <StatRow label="Ready" value={String((stats.fts as { ready?: boolean; rowCount?: number; error?: string }).ready)} />
              )}
              {(stats.fts as { ready?: boolean; rowCount?: number; error?: string }).rowCount !== undefined && (
                <StatRow label="Row count" value={(stats.fts as { ready?: boolean; rowCount?: number; error?: string }).rowCount?.toLocaleString()} />
              )}
              {(stats.fts as { ready?: boolean; rowCount?: number; error?: string }).error && (
                <StatRow label="Error" value={<span className="text-destructive">{(stats.fts as { ready?: boolean; rowCount?: number; error?: string }).error}</span>} />
              )}
            </section>
          )}

          {stats.semantic && (
            <section className="rounded-lg border p-4">
              <div className="mb-3 flex items-center gap-2">
                <Activity className="h-4 w-4 text-muted-foreground" />
                <h2 className="text-sm font-semibold">Meaning search</h2>
              </div>
              <StatRow label="Enabled" value={String(stats.semantic.enabled)} />
              {stats.semantic.enabled && (
                <>
                  {/* What actually embeds where — from the inferd router rules
                      (server-wide, read-only for now): notes/emails + text-file
                      blobs → text; image/* → image. Falls back to synapsd's gap
                      default only if the inferd routing isn't available. */}
                  {stats.inferd?.routing
                    ? Object.entries(stats.inferd.routing).map(([space, matchers]) => (
                        <StatRow key={`route-${space}`} label={`Goes to ${spaceLabel(space).toLowerCase()}`} value={<span className="font-mono text-[11px]">{matchers.join(', ')}</span>} />
                      ))
                    : <StatRow label="Text-embeddable (gap default)" value={stats.semantic.embeddableSchemas?.join(', ')} />}
                  {/* Per-space STORAGE stats — row/doc counts, so a re-embed's
                      progress is visible. Which model/backend fills each space
                      (and the queue driving it) is in Embeddings, above. */}
                  {stats.semantic.vectorSpaces && Object.entries(stats.semantic.vectorSpaces).map(([name, sp]) => (
                    <StatRow
                      key={name}
                      label={`${spaceLabel(name)} (${sp.dim ?? '?'}-d)`}
                      value={sp.error
                        ? <span className="text-destructive">{sp.error}</span>
                        : `${(sp.embeddedDocs ?? 0).toLocaleString()} documents indexed · ${(sp.chunkRows ?? 0).toLocaleString()} vectors`}
                    />
                  ))}
                  <StatRow label="Photo relevance" value={stats.semantic.imageFloorMode === 'absolute' ? 'absolute cutoff' : `relative ±${stats.semantic.imageRelativeMargin ?? 0.035}`} mono />
                  <StatRow label={stats.semantic.imageFloorMode === 'absolute' ? 'Image relevance floor' : 'Hard ceiling'} value={stats.semantic.imageMaxDistance == null ? 'off' : stats.semantic.imageMaxDistance} mono />
                  <StatRow
                    label="Fusion weights (lexical · text · image)"
                    value={`${stats.semantic.searchWeights?.fts ?? 2} · ${stats.semantic.searchWeights?.dense ?? 1} · ${stats.semantic.searchWeights?.image ?? 2}`}
                    mono
                  />
                  <SearchTuning workspaceName={workspaceName} current={stats.semantic.imageMaxDistance} weights={stats.semantic.searchWeights} floorMode={stats.semantic.imageFloorMode} relativeMargin={stats.semantic.imageRelativeMargin} onDone={onRefresh} />
                </>
              )}
            </section>
          )}
        </>
      )}
    </div>
  )
}

export default function WorkspaceSettingsPage() {
  const { workspaceName } = useParams<{ workspaceName: string }>()
  return <WorkspaceSettingsContent key={workspaceName} />
}

function WorkspaceSettingsContent() {
  const { workspaceName, tab } = useParams<{ workspaceName: string; tab?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  // Automation deep links. ?section=activity&handler=<rule id>&run=<run id>
  // opens what a rule did; ?place=backends:/workspace/home/Scans starts a
  // placement from that folder (&placeTo=backend|virtual settles the
  // direction); ?downloadFrom=dir:/Reading opens the rule
  // form for a download rule on it. The last two come from tree menus.
  const sectionParam = searchParams.get('section')
  const automationTab = AUTOMATION_TABS.find((s) => s === sectionParam)
  const runsHandlerParam = searchParams.get('handler') || undefined
  const runIdParam = searchParams.get('run') || undefined
  const activityFocus = useMemo(() => (runsHandlerParam || runIdParam ? { handler: runsHandlerParam, runId: runIdParam } : undefined), [runsHandlerParam, runIdParam])
  const placeParam = searchParams.get('place')
  const placeToParam = searchParams.get('placeTo')
  const placeFrom = useMemo(() => {
    if (!placeParam) return null
    return placeToParam === 'backend' || placeToParam === 'virtual' ? { from: placeParam, to: placeToParam } as const : { from: placeParam }
  }, [placeParam, placeToParam])
  const ruleFrom = searchParams.get('ruleFrom')
  const downloadFrom = searchParams.get('downloadFrom')
  const prefillRule = useMemo<RulePrefill | null>(() => ruleFrom ? { kind: 'folder', path: ruleFrom } : (downloadFrom ? { kind: 'download', path: downloadFrom } : null), [downloadFrom, ruleFrom])
  const clearParam = useCallback((key: string) => {
    setSearchParams((prev) => { prev.delete(key); return prev }, { replace: true })
  }, [setSearchParams])
  const clearRulePrefill = useCallback(() => clearParam(ruleFrom ? 'ruleFrom' : 'downloadFrom'), [clearParam, ruleFrom])
  const clearPlace = useCallback(() => {
    setSearchParams((prev) => { prev.delete('place'); prev.delete('placeTo'); return prev }, { replace: true })
  }, [setSearchParams])
  const navigate = useNavigate()
  const { showToast } = useToast()
  // Tab is URL-driven (/workspaces/:name/settings/:tab); bare or invalid tab
  // segments normalize to /settings/general below.
  // Bare, invalid and retired tab segments (embedding, trash) normalize to the
  // section that now owns them.
  const isMobile = useIsMobile()
  const { goBack } = useMenu()
  const activeTab: SettingsTab = resolveWorkspaceSettingsTab(tab)
  useEffect(() => {
    if (tab !== activeTab) navigate(`/workspaces/${workspaceName}/settings/${activeTab}`, { replace: true })
  }, [tab, activeTab, workspaceName, navigate])
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const canManage = canManageWorkspace(workspace)
  // Bumped by actions that change the workspace's runtime state (export stops
  // it, import adds one) so the loader below re-reads it.
  const [reloadKey, setReloadKey] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [isDestroying, setIsDestroying] = useState(false)
  const [label, setLabel] = useState('')
  const [description, setDescription] = useState('')
  const [color, setColor] = useState('#FFFFFF')
  const [icon, setIcon] = useState<string | null>(null)
  const [pickerPos, setPickerPos] = useState<{ x: number; y: number } | null>(null)
  const [shares, setShares] = useState<WorkspacePublicCanvasShare[]>([])
  const [services, setServices] = useState<WorkspaceServicesStatus | null>(null)
  const [dataBackends, setDataBackends] = useState<Backend[]>([])
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [dbStats, setDbStats] = useState<WorkspaceDbStats | null>(null)
  const [isLoadingDbStats, setIsLoadingDbStats] = useState(false)
  const [allDevices, setAllDevices] = useState<Device[]>([])
  const [linkedDevices, setLinkedDevices] = useState<WorkspaceDevice[]>([])
  const [isLoadingDevices, setIsLoadingDevices] = useState(false)
  const [deviceBusy, setDeviceBusy] = useState<string | null>(null)

  const workspaceId = workspaceName || workspace?.id || ''
  // Latest id for the loaders below: keeping them identity-stable (deps only on
  // the stable showToast) lets effects depend on them without re-running when
  // the workspace object loads.
  const workspaceIdRef = useRef(workspaceId)
  useEffect(() => { workspaceIdRef.current = workspaceId })

  const loadShares = useCallback(async (id?: string) => {
    const target = id ?? workspaceIdRef.current
    if (!target) return
    try {
      const result = await listWorkspaceShares(target)
      setShares(result.publicCanvasShares)
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to load shares', variant: 'destructive' })
    }
  }, [showToast])

  const loadDbStats = useCallback(async (id?: string) => {
    const target = id ?? workspaceIdRef.current
    if (!target) return
    setIsLoadingDbStats(true)
    try {
      const stats = await getWorkspaceDbStats(target)
      setDbStats(stats)
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to load DB stats', variant: 'destructive' })
    } finally {
      setIsLoadingDbStats(false)
    }
  }, [showToast])

  const loadDevices = useCallback(async (id?: string) => {
    const target = id ?? workspaceIdRef.current
    if (!target) return
    setIsLoadingDevices(true)
    try {
      const [all, linked] = await Promise.all([listDevices(), listWorkspaceDevices(target)])
      setAllDevices(all)
      setLinkedDevices(linked)
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to load devices', variant: 'destructive' })
    } finally {
      setIsLoadingDevices(false)
    }
  }, [showToast])

  const handleLinkDevice = async (deviceId: string) => {
    setDeviceBusy(deviceId)
    try {
      const device = allDevices.find(d => d.deviceId === deviceId)
      if (!device) throw new Error('Device not found in your account')
      await linkWorkspaceDevice(workspaceId, device)
      await loadDevices()
      showToast({ title: 'Linked', description: `Device linked to workspace` })
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to link device', variant: 'destructive' })
    } finally {
      setDeviceBusy(null)
    }
  }

  const handleUnlinkDevice = async (deviceId: string) => {
    setDeviceBusy(deviceId)
    try {
      await unlinkWorkspaceDevice(workspaceId, deviceId)
      setLinkedDevices(prev => prev.filter(d => d.deviceId !== deviceId))
      showToast({ title: 'Unlinked', description: `Device removed from workspace` })
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to unlink device', variant: 'destructive' })
    } finally {
      setDeviceBusy(null)
    }
  }

  const handleUpdateDevice = async (deviceId: string, patch: { name?: string; description?: string }) => {
    setDeviceBusy(`edit:${deviceId}`)
    try {
      const updated = await updateDevice(deviceId, patch)
      setAllDevices(prev => prev.map(d => d.deviceId === deviceId ? { ...d, ...updated } : d))
      showToast({ title: 'Saved', description: 'Device updated' })
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to update device', variant: 'destructive' })
    } finally {
      setDeviceBusy(null)
    }
  }

  const loadRuntimeSettings = useCallback(async (id?: string) => {
    const target = id ?? workspaceIdRef.current
    if (!target) return
    const [nextServices, nextBackends] = await Promise.all([
      getWorkspaceServicesStatus(target).catch(() => null),
      listBackends(target).catch(() => [] as Backend[]),
    ])
    setServices(nextServices)
    // The Data tab manages storage backends; imap accounts have their own panel.
    setDataBackends(nextBackends.filter((b) => b.kind === 'storage'))
  }, [])

  // Keep the "indexing m / n" readout live while any backend scan is running.
  const anyResyncing = dataBackends.some((b) => b.resyncing)
  useEffect(() => {
    if (!canManage || !anyResyncing || !workspaceId) return
    const timer = setInterval(() => { loadRuntimeSettings() }, 4000)
    return () => clearInterval(timer)
  }, [canManage, anyResyncing, workspaceId, loadRuntimeSettings])

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const workspaces = await listWorkspaces()
        if (cancelled) return
        const ws = workspaces.find(w => w.id === workspaceName) ?? workspaces.find(w => w.name === workspaceName)
        setWorkspace(ws ?? null)
        if (ws) {
          // Check before mounting tabs or issuing any privileged requests.
          if (!canManageWorkspace(ws)) return
          setLabel(ws.label || '')
          setDescription(ws.description || '')
          setColor(ws.color || '#FFFFFF')
          setIcon(ws.icon ?? null)
          if (ws.status === 'active') await Promise.all([loadShares(workspaceName || ws.id), loadRuntimeSettings(workspaceName || ws.id)])
        }
      } catch {
        if (!cancelled) showToast({ title: 'Error', description: 'Failed to load workspace', variant: 'destructive' })
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }
    load()
    return () => { cancelled = true }
  }, [workspaceName, loadShares, loadRuntimeSettings, showToast, reloadKey])

  useEffect(() => {
    const refresh = () => setReloadKey(value => value + 1)
    window.addEventListener('workspaces:refresh', refresh)
    return () => window.removeEventListener('workspaces:refresh', refresh)
  }, [])

  // Mirror "already loaded / in flight" into refs so the lazy tab loader below
  // keeps its run-once-per-visit semantics without depending on the very state
  // its fetches mutate (which would retrigger it).
  const dbTabSatisfiedRef = useRef(false)
  const devicesTabSatisfiedRef = useRef(false)
  useEffect(() => {
    dbTabSatisfiedRef.current = Boolean(dbStats) || isLoadingDbStats
    devicesTabSatisfiedRef.current = isLoadingDevices || allDevices.length > 0
  })

  useEffect(() => {
    if (!canManage) return
    if (workspace?.status === 'active' && activeTab === 'db' && workspaceId && !dbTabSatisfiedRef.current) {
      loadDbStats()
    }
    if (workspace?.status === 'active' && activeTab === 'devices' && workspaceId && !devicesTabSatisfiedRef.current) {
      loadDevices()
    }
  }, [canManage, activeTab, workspaceId, workspace?.status, loadDbStats, loadDevices])

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!workspace) return
    setIsSaving(true)
    try {
      await updateWorkspace(workspaceId, { label: label.trim(), description: description.trim(), color, icon })
      window.dispatchEvent(new CustomEvent('workspaces:refresh'))
      showToast({ title: 'Saved', description: 'Workspace settings updated' })
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Save failed', variant: 'destructive' })
    } finally {
      setIsSaving(false)
    }
  }

  const handleDestroy = async () => {
    if (!workspace) return
    if (window.prompt(`Destroy workspace "${workspace.label || workspace.name}" and all its documents? This cannot be undone. Type the workspace name "${workspace.name}" to confirm:`) !== workspace.name) return
    setIsDestroying(true)
    try {
      await removeWorkspace(workspaceId)
      window.dispatchEvent(new CustomEvent('workspaces:refresh'))
      showToast({ title: 'Destroyed', description: `${workspace.label || workspace.name} has been removed` })
      navigate('/workspaces')
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Destroy failed', variant: 'destructive' })
    } finally {
      setIsDestroying(false)
    }
  }

  // Backend mutations change the backends tree (mount nodes come and go) but
  // the menu tree caches per workspace — drop the cache and poke any mounted
  // tree view so the change shows without a manual reload.
  const refreshBackendsTree = () => {
    for (const id of [workspaceName, workspace?.name, workspace?.id]) {
      if (id) invalidateWorkspaceTreeCache(id, 'backends')
    }
    window.dispatchEvent(new CustomEvent('workspace:tree:refresh', { detail: { workspaceName: workspaceId } }))
  }

  const toggleService = async (serviceId: ServiceId, enabled: boolean) => {
    setBusyAction(`service:${serviceId}`)
    try {
      if (enabled) {
        await disableWorkspaceService(workspaceId, serviceId)
      } else {
        await enableWorkspaceService(workspaceId, serviceId)
      }
      await loadRuntimeSettings()
      showToast({ title: enabled ? 'Disabled' : 'Enabled', description: `${serviceId} ${enabled ? 'disabled' : 'enabled'}` })
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to toggle service', variant: 'destructive' })
    } finally {
      setBusyAction(null)
    }
  }

  const copyShareUrl = async (share: WorkspacePublicCanvasShare) => {
    const url = `${window.location.origin}${share.url}`
    await navigator.clipboard?.writeText(url)
    showToast({ title: 'Copied', description: url })
  }

  const revokeShare = async (share: WorkspacePublicCanvasShare) => {
    if (!workspace) return
    if (!window.confirm(`Revoke public share for "${share.path}"?`)) return
    setBusyAction(`share:${share.code}`)
    try {
      await revokeWorkspacePublicCanvasShare(workspaceId, share.code)
      await loadShares(workspaceId)
      window.dispatchEvent(new CustomEvent('workspace:tree:refresh', { detail: { workspaceName: workspaceId } }))
      showToast({ title: 'Revoked', description: 'Public canvas link no longer works' })
    } catch (err) {
      showToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to revoke share', variant: 'destructive' })
    } finally {
      setBusyAction(null)
    }
  }

  const section = WORKSPACE_SETTINGS_SECTIONS.find(sec => sec.id === activeTab)!

  if (isLoading) return <div className="p-6 text-sm text-muted-foreground">Loading...</div>
  if (!workspace) return <div className="p-6 text-sm text-muted-foreground">Workspace not found</div>
  if (!canManage) return <div className="space-y-3 p-6">
    <h1 className="font-semibold">{workspace.label || workspace.name}</h1>
    <p className="text-sm text-muted-foreground">Workspace settings are available to owners and admins.</p>
    <Button variant="outline" onClick={() => navigate(`/workspaces/${workspaceName}`)}>Back to workspace</Button>
  </div>

  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <div className="mx-auto max-w-5xl p-6 pb-12 max-md:px-4 max-md:pb-rail-stack">
      {/* One section at a time — the section list lives in M2, so this page
          never grows a tab strip. */}
      <PageHeader
        compact
        className="mb-6 border-b pb-4"
        title={`${section.label} - ${workspace.label || workspace.name}`}
        description={`This workspace · ${section.description}`}
        backTo={`/workspaces/${workspaceName}`}
        // Mobile has no room for the M2 panel beside the content, so Back
        // reopens it at the section list rather than leaving settings — the
        // step the tab strip used to stand in for. On desktop M2 is already
        // visible, so Back means "leave settings".
        onBack={isMobile ? goBack : undefined}
      />

      {workspace.status !== 'active' && activeTab !== 'general' && activeTab !== 'backups' && (
        <p className="text-sm text-muted-foreground">Start this workspace to access these settings. General settings and protection remain available while stopped.</p>
      )}

      {activeTab === 'backups' && <div className="space-y-5">
        <WorkspaceBackupsPanel workspaceId={workspaceId} onRestored={() => setReloadKey(k => k + 1)} />
        <WorkspaceManifestPanel workspaceId={workspaceId} workspaceUuid={workspace?.id} />
      </div>}

      {activeTab === 'general' && (
        <div className="space-y-6">
          <form onSubmit={handleSave} className="space-y-4 rounded-lg border p-4">
            <div>
              <label htmlFor="ws-id" className="text-sm font-medium">Workspace ID</label>
              <Input id="ws-id" value={workspace.id} readOnly className="font-mono text-sm" onFocus={e => e.currentTarget.select()} />
            </div>
            <div>
              <label htmlFor="ws-label" className="text-sm font-medium">Label</label>
              <Input id="ws-label" value={label} onChange={e => setLabel(e.target.value)} placeholder="Workspace Label" />
            </div>
            <div>
              <label htmlFor="ws-description" className="text-sm font-medium">Description</label>
              <Input id="ws-description" value={description} onChange={e => setDescription(e.target.value)} placeholder="Description (optional)" />
            </div>
            <div>
              <label className="text-sm font-medium">Icon &amp; color</label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  title="Pick icon &amp; color"
                  onClick={(e) => setPickerPos({ x: Math.min(e.clientX, window.innerWidth - 290), y: Math.min(e.clientY, window.innerHeight - 360) })}
                  className="flex h-10 w-10 items-center justify-center rounded-md border hover:bg-accent"
                >
                  <Icon icon={icon || DEFAULT_WORKSPACE_ICON} width={22} height={22} color={visibleAccentColor(color)} />
                </button>
                <Input id="ws-color" type="color" value={color} onChange={e => setColor(e.target.value)} className="h-10 w-16 p-1" />
                <Button type="button" variant="outline" size="sm" onClick={() => setColor(generateNiceRandomHexColor())}>Randomize</Button>
              </div>
            </div>
            <Button type="submit" disabled={isSaving || !label.trim()}>{isSaving ? 'Saving...' : 'Save Changes'}</Button>
          </form>

          {pickerPos && (
            <LayerIconPicker
              x={pickerPos.x}
              y={pickerPos.y}
              current={{ icon: icon ?? undefined, color }}
              onChange={(change: LayerStyle) => {
                if ('icon' in change) setIcon(change.icon ?? null)
                if ('color' in change && change.color) setColor(change.color)
              }}
              onClose={() => setPickerPos(null)}
            />
          )}

          <WorkspaceProtectionPanel currentMode={workspace.protection?.mode} workspaceId={workspaceId} isActive={workspace.status === 'active'} onChanged={() => setReloadKey(k => k + 1)} />
          {workspace.status === 'active' && <DefaultFoldersSection workspaceName={workspaceName!} />}
          {workspace.status === 'active' && <WorkspaceTreesPanel key={workspaceName} workspaceName={workspaceName!} />}

          {workspace.status === 'active' && <WorkspaceUsageSection workspaceId={workspaceId} />}

          <WorkspacePortabilitySection
            workspaceId={workspaceId}
            workspaceName={workspace.label || workspace.name}
            isActive={workspace.status === 'active'}
            onChanged={() => setReloadKey(k => k + 1)}
          />

          <section className="rounded-lg border border-destructive/30 p-4">
            <h2 className="mb-3 text-sm font-semibold text-destructive">Danger Zone</h2>
            <Button variant="destructive" disabled={isDestroying} onClick={handleDestroy}>
              <Trash2 className="mr-2 h-4 w-4" />
              {isDestroying ? 'Destroying...' : 'Destroy Workspace'}
            </Button>
          </section>
        </div>
      )}

      {workspace.status === 'active' && activeTab === 'shares' && (
        <div className="space-y-4">
          <section className="rounded-lg border p-4">
            <div className="mb-3">
              <h2 className="text-sm font-semibold">Members</h2>
              <p className="text-xs text-muted-foreground">Share this workspace with teammates by e-mail or with a whole directory group. It shows up in their workspace list on this server.</p>
            </div>
            <MembersManager workspaceId={workspaceId} />
          </section>

          <section className="space-y-3 rounded-lg border p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-semibold">Public Canvas Shares</h2>
                <p className="text-xs text-muted-foreground">Active public canvas links for this workspace.</p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => loadShares()}>
                <RefreshCw className="mr-2 h-3.5 w-3.5" />
                Refresh
              </Button>
            </div>
            {shares.length === 0 ? (
              <div className="rounded-md border p-4 text-sm text-muted-foreground">No public canvas shares. Good.</div>
            ) : shares.map(share => {
              const url = `${window.location.origin}${share.url}`
              return (
                <div key={share.code} className="rounded-md border p-3">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                    <div className="min-w-0">
                      <div className="truncate font-mono text-sm">{share.path}</div>
                      <div className="mt-1 text-xs text-muted-foreground">{share.treeName} / {share.treeType} - created {new Date(share.createdAt).toLocaleString()}</div>
                      {share.lockedBy?.length > 0 && (
                        <div className="mt-1 text-[11px] text-muted-foreground">locks: {share.lockedBy.join(', ')}</div>
                      )}
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <Button type="button" variant="outline" size="sm" onClick={() => copyShareUrl(share)}><Copy className="h-3.5 w-3.5" /></Button>
                      <Button type="button" variant="outline" size="sm" onClick={() => window.open(url, '_blank', 'noreferrer')}><ExternalLink className="h-3.5 w-3.5" /></Button>
                      <Button type="button" variant="outline" size="sm" disabled={busyAction === `share:${share.code}`} onClick={() => revokeShare(share)} className="text-destructive hover:text-destructive"><Unlink className="h-3.5 w-3.5" /></Button>
                    </div>
                  </div>
                  <div className="mt-2 truncate rounded bg-muted/40 px-2 py-1 font-mono text-xs text-muted-foreground">{url}</div>
                </div>
              )
            })}
          </section>

          <section className="rounded-lg border p-4">
            <div className="mb-3">
              <h2 className="text-sm font-semibold">Workspace ACL Tokens</h2>
              <p className="text-xs text-muted-foreground">Generate token-based workspace access for devices, scripts, and other users.</p>
            </div>
            <TokenManager workspaceId={workspaceId} />
          </section>
        </div>
      )}

      {workspace.status === 'active' && activeTab === 'data' && (
        <StorageSettingsPanel
          workspaceId={workspaceId}
          workspaceName={workspaceName}
          backends={dataBackends}
          onBackendChange={(current) => setDataBackends(prev => prev.map(item => item.driver === current.driver && item.address === current.address ? current : item))}
          reload={loadRuntimeSettings}
          refreshTree={refreshBackendsTree}
        />
      )}

      {workspace.status === 'active' && activeTab === 'db' && (
        <div className="space-y-8">
          <SearchPipelineExplainer />
          {/* Models lead: this is the part people come here to change. Index
              maintenance and raw counts are the rarer, mechanical half. */}
          {workspaceId && (
            <section className="space-y-3">
              <div>
                <h2 className="text-sm font-semibold">Meaning search & image descriptions</h2>
                <p className="text-xs text-muted-foreground">
                  Which AI models read this workspace's text and images, and where they run.
                </p>
              </div>
              <InferdSettingsPanel workspaceId={workspaceId} workspaceName={workspaceName!} />
            </section>
          )}
          <DbStatsTab
            stats={dbStats}
            isLoading={isLoadingDbStats}
            onRefresh={() => loadDbStats()}
            workspaceName={workspaceName!}
          />
        </div>
      )}

      {workspace.status === 'active' && activeTab === 'devices' && (
        <DevicesTab
          allDevices={allDevices}
          linkedDevices={linkedDevices}
          isLoading={isLoadingDevices}
          deviceBusy={deviceBusy}
          onRefresh={() => loadDevices()}
          onLink={handleLinkDevice}
          onUnlink={handleUnlinkDevice}
          onUpdate={handleUpdateDevice}
        />
      )}

      {workspace.status === 'active' && activeTab === 'sync' && (
        <section className="rounded-lg border p-4">
          <SyncPanel workspaceId={workspaceId} workspaceUuid={workspace?.id} />
        </section>
      )}

      {workspace.status === 'active' && activeTab === 'services' && (
        <div className="space-y-4">
          {/* External poll-synced sources (GitHub / Slack / GCal / CalDAV /
              Teams) — background sync services over the backends facade,
              read-only mirrors into the backends tree. */}
          {workspaceId && <ConnectorsSection workspaceId={workspaceId} />}
          {workspaceId && canManage && <CaptureSettingsPanel key={workspaceId} workspaceId={workspaceId} />}
          <div className="space-y-3">
            {SERVICE_ITEMS.map(service => {
              const status = services?.[service.id] || services?.[service.id === 'git' ? 'dotfiles' : service.id === 'webdav' ? 'home' : 'imap']
              const enabled = !!status?.enabled
              return (
                <section key={service.id} className="rounded-lg border p-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <Server className="h-4 w-4 text-muted-foreground" />
                        <h2 className="text-sm font-semibold">{service.title}</h2>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">{service.description}</p>
                      <p className="mt-2 text-[11px] text-muted-foreground">initialized: {status?.initialized ? 'true' : 'false'}</p>
                    </div>
                    <Switch checked={enabled} disabled={busyAction === `service:${service.id}`} onClick={() => toggleService(service.id, enabled)} />
                  </div>
                </section>
              )
            })}
          </div>

          <section className="rounded-lg border p-4">
            <ImapMailboxesPanel workspaceId={workspaceId} enabled={!!(services?.imap?.enabled || services?.imapSync?.enabled)} />
          </section>
        </div>
      )}

      {workspace.status === 'active' && activeTab === 'automation' && (
        <AutomationPanel
          workspaceId={workspaceId} initialTab={automationTab} activityFocus={activityFocus}
          prefillRule={prefillRule} onPrefillConsumed={clearRulePrefill}
          placeFrom={placeFrom} onPlaceConsumed={clearPlace}
        />
      )}
      </div>
    </div>
  )
}

// Settings → General: create the starter folder set in this workspace.
function DefaultFoldersSection({ workspaceName }: { workspaceName: string }) {
  const { selected, setSelected, tree, setTree, toggle } = useFolderSelection()
  const [creating, setCreating] = useState(false)
  const [result, setResult] = useState<string | null>(null)

  const create = async () => {
    setCreating(true)
    setResult(null)
    const { ok, failed } = await createDefaultFolders(workspaceName, Array.from(selected), tree)
    setCreating(false)
    setResult(failed ? `${ok} created, ${failed} failed` : `${ok} folder(s) created`)
    setSelected(new Set())
  }

  return (
    <section className="rounded-lg border p-4">
      <h2 className="text-sm font-semibold">Default folders</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Create a set of common folders with matching icons and colors.
      </p>
      <div className="mt-3">
        <DefaultFoldersPicker selected={selected} onToggle={toggle} tree={tree} onTreeChange={setTree} disabled={creating} idPrefix="settings-default-folders" />
      </div>
      <div className="mt-3 flex items-center gap-3">
        <Button type="button" size="sm" disabled={creating || selected.size === 0} onClick={create}>
          {creating ? 'Creating…' : `Create ${selected.size || ''} folder(s)`}
        </Button>
        {result && <span className="text-xs text-muted-foreground">{result}</span>}
      </div>
    </section>
  )
}

// Settings → Search & indexing: what happens to a document once it is added,
// in the order it happens, so the controls below have something to hang on.
const SEARCH_STEPS: { title: string; body: string; detail: string }[] = [
  {
    title: 'Word search',
    body: 'Every document\'s text is indexed as soon as it is added, so exact words and phrases are found. Always on; no AI involved.',
    detail: 'full-text index',
  },
  {
    title: 'Meaning search',
    body: 'An AI model turns each document and image into a numeric fingerprint, so "beach at sunset" finds a matching photo even when those words appear nowhere. Text and images each have their own model.',
    detail: 'embeddings',
  },
  {
    title: 'Image descriptions',
    body: 'Optionally, a vision model writes a few sentences about each image. Those sentences become searchable, by words and by meaning.',
    detail: 'captions',
  },
]

function SearchPipelineExplainer() {
  return (
    <section className="rounded-lg border bg-muted/30 p-4">
      <h2 className="text-sm font-semibold">How search works in this workspace</h2>
      <ol className="mt-3 grid gap-3 sm:grid-cols-3">
        {SEARCH_STEPS.map((step, i) => (
          <li key={step.title} className="min-w-0">
            <p className="text-xs font-medium">
              <span className="mr-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-primary/10 text-[10px] tabular-nums text-primary">{i + 1}</span>
              {step.title}
              <span className="ml-1.5 font-normal text-muted-foreground">({step.detail})</span>
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{step.body}</p>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-xs text-muted-foreground">
        Results from all three are combined. The models run in Canvas&apos;s inference service on this server by
        default, with nothing to set up. You can point them at a faster machine, such as a GPU box running Ollama or
        vLLM, under <span className="font-medium">Where models run</span> below.
      </p>
    </section>
  )
}

// ── DB maintenance (admin reindex endpoints) ─────────────────────────────────
// STORAGE-level ops only (bitmaps, FTS, Lance table compaction); every op shows
// its description inline (tooltips are useless on touch). Destructive variants
// (rebuild) sit behind a confirm. All idempotent server-side. The server runs
// each as a job with a receipt (a rebuild over a large workspace outlasts any
// request); the notice follows it and the pane reattaches to a job already
// running. Embedding-level work — backfill/re-embed, model choice, the queue —
// lives on the Embedding tab, which has the scoped reindex control.
function ReindexSection({ workspaceName, vectorSpaces, onDone }: { workspaceName: string; vectorSpaces: string[]; onDone: () => void }) {
  const { showProgress } = useToast()
  const [active, setActive] = useState<DbMaintenanceJob | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const follow = useCallback((job: DbMaintenanceJob) => {
    setActive(job)
    followDbMaintenance(showProgress, workspaceName, job)
      .then(done => { setMessage(`${dbJobLabel(done)}: ${dbJobSummary(done)}`); onDone() })
      .catch(err => setMessage(err instanceof Error ? err.message : 'Reindex failed'))
      .finally(() => setActive(null))
  }, [showProgress, workspaceName, onDone])

  // Reattach to a job started before this pane opened. followDbMaintenance
  // keeps one notice per receipt, so a re-run after a re-render is harmless.
  useEffect(() => {
    let cancelled = false
    getDbMaintenance(workspaceName).then(status => {
      const job = status.jobs.find(isDbJobActive)
      if (job && !cancelled) follow(job)
    }).catch(() => { /* the pane still offers to start one */ })
    return () => { cancelled = true }
  }, [workspaceName, follow])

  const run = async (action: DbMaintenanceAction, options: { rebuild?: boolean; space?: string } = {}, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return
    setMessage(null)
    try {
      follow(await startDbMaintenance(workspaceName, action, options))
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Reindex failed')
    }
  }

  interface Op { key: string; label: string; description: string; confirm?: string; action: DbMaintenanceAction; options?: { rebuild?: boolean; space?: string } }
  const groups: { title: string; ops: Op[] }[] = [
    {
      title: 'Dates & file types',
      ops: [
        { key: 'timelines', label: 'Rebuild timelines', description: 'Recompute created and updated dates used by date filters and the timeline.', action: 'reindex:timelines' },
        { key: 'mime', label: 'Rebuild file types', description: 'Recompute which documents are images, PDFs, videos and so on (used by type filters and image descriptions).', action: 'reindex:mime' },
      ],
    },
    {
      title: 'Word search (full-text, BM25)',
      ops: [
        { key: 'fts', label: 'Add missing', description: 'Index documents that word search does not know about yet. Fast; skips what is already indexed.', action: 'reindex:search' },
        { key: 'fts-rebuild', label: 'Rebuild', description: 'Delete the word-search index and build it again. Use when search misses documents it should find, or after a schema change to what gets indexed.', confirm: 'Delete the word-search index and rebuild it from scratch?', action: 'reindex:search', options: { rebuild: true } },
        { key: 'fts-optimize', label: 'Optimize', description: 'Tidy the index on disk: merge small pieces and drop old versions.', action: 'optimize', options: { space: 'fts' } },
      ],
    },
    // Lance table compaction per LIVE vector space — enumerated from what the
    // workspace actually runs, never a hardcoded pair with stale dims.
    ...(vectorSpaces.length > 0 ? [{
      title: 'Meaning search (vector tables)',
      ops: vectorSpaces.map((space): Op => ({
        key: `${space}-optimize`,
        label: `Optimize ${spaceLabel(space).toLowerCase()}`,
        description: `Tidy the ${spaceLabel(space).toLowerCase()} index on disk and rebuild its fast lookup.`,
        action: 'optimize',
        options: { space },
      })),
    }] : []),
  ]
  const busyKey = active ? groups.flatMap(g => g.ops).find(op => op.action === active.action
    && (op.options?.rebuild ?? false) === (active.options.rebuild ?? false)
    && (op.options?.space ?? null) === (active.options.space ?? null))?.key ?? active.id : null

  return (
    <section className="rounded-lg border p-4">
      <div className="mb-1 flex items-center gap-2">
        <RefreshCw className="h-4 w-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold">Index maintenance</h2>
      </div>
      <p className="mb-3 text-xs text-muted-foreground">Repairs for when search or filters look wrong. All of these are safe to run again.</p>
      <div className="space-y-4">
        {groups.map((group) => (
          <div key={group.title}>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{group.title}</h3>
            <div className="space-y-2">
              {group.ops.map((op) => (
                <div key={op.key} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-44 justify-start"
                    disabled={active !== null}
                    onClick={() => run(op.action, op.options, op.confirm)}
                  >
                    {busyKey === op.key && <RefreshCw className="mr-2 h-3 w-3 animate-spin" />}
                    {op.label}
                  </Button>
                  <span className="min-w-0 flex-1 basis-52 text-xs text-muted-foreground">{op.description}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      {message && <p className="mt-3 text-xs text-muted-foreground">{message}</p>}
    </section>
  )
}
