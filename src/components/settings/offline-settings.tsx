import { useCallback, useEffect, useState } from 'react'
import { Check, HardDriveDownload, Pin, RefreshCw, Trash2, Loader2, X, Ban } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { LinkToCard, type LinkToDestination } from '@/components/menu/shared/LinkToCard'
import { LinkToSidePanel, LINK_TO_SIDE_SIZE } from '@/components/menu/shared/LinkToSidePanel'
import { useToastHelpers } from '@/hooks/useToastHelpers'
import {
  GIB,
  clearOfflineCaches,
  evictToBudget,
  getOfflineSettings,
  getOfflineUsage,
  listPinScopes,
  removePinScope,
  setOfflineSettings,
  pinScopeId,
  type PinScope,
  type OfflineSettings as Settings,
  type OfflineUsage,
} from '@/lib/offline'
import { warmPinScope, type PinProgress, type PinScopeTarget } from '@/services/offline'
import { ABSTRACTION_PREFIX, SCHEMA_META, schemaMeta } from '@/lib/schema-meta'
import { listWorkspaceBitmaps, listWorkspaces, DEFAULT_WORKSPACE_TREE_NAME } from '@/services/workspace'

const BUDGET_OPTIONS = [
  { label: '1 GB', bytes: 1 * GIB },
  { label: '2 GB', bytes: 2 * GIB },
  { label: '4 GB', bytes: 4 * GIB },
  { label: '8 GB', bytes: 8 * GIB },
]

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  if (bytes < GIB) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / GIB).toFixed(2)} GB`
}

// The SW memoizes settings for a few seconds; poke it so a toggle applies now.
function notifyServiceWorker(): void {
  navigator.serviceWorker?.controller?.postMessage({ type: 'OFFLINE_SETTINGS_CHANGED' })
}

export function OfflineSettings() {
  const { showSuccessToast, showErrorToast } = useToastHelpers()
  const [settings, setSettings] = useState<Settings | null>(null)
  const [usage, setUsage] = useState<OfflineUsage | null>(null)
  const [persisted, setPersisted] = useState<boolean | null>(null)
  const [workspaces, setWorkspaces] = useState<string[]>([])
  const [scopes, setScopes] = useState<PinScope[]>([])
  const [warming, setWarming] = useState<Record<string, PinProgress>>({})
  const [clearing, setClearing] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)

  const [picked, setPicked] = useState<(LinkToDestination & { wholeWorkspace?: boolean })[]>([])
  const [schemaList, setSchemaList] = useState<{ workspace: string; keys: string[] } | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const busy = clearing || Object.keys(warming).length > 0
  const workspace = picked[0]?.workspaceName
  const schemas = schemaList && schemaList.workspace === workspace ? schemaList.keys : []
  useEffect(() => {
    if (!workspace) return
    let cancelled = false
    listWorkspaceBitmaps(workspace).then(keys => {
      const types = keys.filter(key => key.startsWith(ABSTRACTION_PREFIX))
      if (!cancelled) setSchemaList({ workspace, keys: (types.length ? types : Object.keys(SCHEMA_META)).sort() })
    })
    return () => { cancelled = true }
  }, [workspace])

  const refresh = useCallback(() => {
    getOfflineSettings().then(setSettings).catch(() => {})
    getOfflineUsage().then(setUsage).catch(() => {})
    listPinScopes().then((s) => setScopes(s.sort((a, b) => a.id.localeCompare(b.id)))).catch(() => {})
    navigator.storage?.persisted?.().then(setPersisted).catch(() => {})
  }, [])

  useEffect(() => {
    refresh()
    listWorkspaces()
      .then((ws) => setWorkspaces(ws.map((w) => w.name).filter(Boolean).sort()))
      .catch(() => {})
  }, [refresh])

  const apply = async (next: Settings) => {
    setSettings(next)
    await setOfflineSettings(next)
    notifyServiceWorker()
    if (next.enabled) {
      // Without persistence the browser may evict the whole origin under disk
      // pressure (iOS Safari especially) — ask once, keep whatever we get.
      navigator.storage?.persist?.().then(setPersisted).catch(() => {})
    }
    // A budget shrink should reclaim space right away, not on the next fetch.
    evictToBudget(next.budgetBytes).then(refresh).catch(() => {})
  }

  const toggleWorkspaceExcluded = (name: string) => {
    if (!settings) return
    const excluded = settings.excludedWorkspaces.includes(name)
      ? settings.excludedWorkspaces.filter((w) => w !== name)
      : [...settings.excludedWorkspaces, name]
    void apply({ ...settings, excludedWorkspaces: excluded })
  }

  const handleClear = async () => {
    setClearing(true)
    try {
      await clearOfflineCaches()
      showSuccessToast('Offline cache cleared')
      refresh()
    } catch (err) {
      showErrorToast(err instanceof Error ? err.message : 'Failed to clear cache')
    } finally {
      setClearing(false)
    }
  }

  const handleWarm = async (target: PinScopeTarget) => {
    const id = pinScopeId(target.workspaceRef, target.treeName, target.path, target.schema, target.wholeWorkspace)
    setWarming((w) => ({ ...w, [id]: { done: 0, total: 0, bytes: 0 } }))
    try {
      const scope = await warmPinScope(target, (p) =>
        setWarming((w) => ({ ...w, [id]: p })))
      if (scope.truncated || scope.failed) {
        showErrorToast(`Partial pin (${formatBytes(scope.bytes)}). ${scope.truncated ? 'Size budget reached.' : ''} ${scope.failed || 0} documents incomplete.`)
      } else {
        showSuccessToast(`Pinned ${scope.workspaceRef}:${scope.path} (${formatBytes(scope.bytes)})`)
      }
    } catch (err) {
      showErrorToast(err instanceof Error ? err.message : 'Failed to pin')
    } finally {
      setWarming((w) => {
        const { [id]: _done, ...rest } = w
        return rest
      })
      refresh()
    }
  }

  const pinSelection = async () => {
    setPicked([])
    for (const { workspaceName, treeName, treeType, path, wholeWorkspace } of picked) {
      for (const schema of selected.length ? selected : [undefined]) {
        await handleWarm({ workspaceRef: workspaceName, path, treeName, treeType, schema, wholeWorkspace })
      }
    }
  }

  const handleRemoveScope = async (id: string) => {
    await removePinScope(id)
    refresh()
  }

  if (!settings) return null

  return (
    <div className="space-y-8">
      <section>
        <SectionHeading
          title="Offline cache"
          description="Keep documents you open (and scopes you pin) readable without a connection. Cached on this device only; least-recently-used files are evicted when the size budget fills. Video streaming is not cached."
        />
        <div className="flex flex-col gap-4">
          <button disabled={busy}
            type="button"
            onClick={() => apply({ ...settings, enabled: !settings.enabled })}
            aria-pressed={settings.enabled}
            className={cn(
              'focus-ring flex items-center gap-3 rounded-lg border p-4 text-left transition-colors',
              settings.enabled ? 'border-primary bg-accent' : 'border-input hover:bg-muted/40',
            )}
          >
            <HardDriveDownload className="h-5 w-5 shrink-0 text-muted-foreground" />
            <span className="flex-1">
              <span className="block text-sm font-medium">{settings.enabled ? 'Enabled' : 'Disabled'}</span>
              <span className="block text-xs text-muted-foreground">
                {settings.enabled
                  ? persisted === false
                    ? 'Storage is not persistent — the browser may still evict the cache under disk pressure'
                    : 'Documents are cached as you browse'
                  : 'Nothing is cached for offline use'}
              </span>
            </span>
            {settings.enabled && <Check className="h-4 w-4 shrink-0 text-primary" />}
          </button>

          {settings.enabled && (
            <>
              <div>
                <p className="mb-2 text-sm font-medium">Size budget</p>
                <div className="flex flex-wrap gap-2">
                  {BUDGET_OPTIONS.map((opt) => (
                    <Button
                      key={opt.bytes} disabled={busy}
                      variant={settings.budgetBytes === opt.bytes ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => apply({ ...settings, budgetBytes: opt.bytes })}
                    >
                      {opt.label}
                    </Button>
                  ))}
                </div>
              </div>

              {usage && (
                <div className="space-y-1.5">
                  <div className="flex items-baseline justify-between text-sm">
                    <span>
                      {formatBytes(usage.contentBytes)} of {formatBytes(settings.budgetBytes)} used
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {usage.contentCount} cached responses{usage.pinnedBytes > 0 ? `, ${formatBytes(usage.pinnedBytes)} pinned` : ''}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${Math.min(100, (usage.contentBytes / settings.budgetBytes) * 100)}%` }}
                    />
                  </div>
                </div>
              )}

              <div>
                <Button variant="outline" size="sm" onClick={handleClear} disabled={busy}>
                  {clearing ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Trash2 className="mr-1.5 h-3.5 w-3.5" />}
                  Clear offline cache
                </Button>
              </div>
            </>
          )}
        </div>
      </section>

      {settings.enabled && (
        <>
          <section>
            <SectionHeading
              title="Pinned scopes"
              description="Pick paths and document types to download on this device. Refresh a pin to pick up changes. Overlapping pins share storage."
            />
            <div className="mb-3 space-y-3">
              <Button size="sm" onClick={() => setPickerOpen(true)} disabled={busy}>
                <Pin className="mr-1.5 h-3.5 w-3.5" />
                {picked.length ? 'Change paths…' : 'Pin paths…'}
              </Button>
              <select aria-label="Pin a whole workspace" className="ml-2 max-w-full rounded-md border bg-background p-2 text-sm"
                disabled={busy} value="" onChange={event => {
                  setPicked([{ workspaceName: event.target.value, treeName: DEFAULT_WORKSPACE_TREE_NAME, treeType: 'context', path: '/', wholeWorkspace: true }])
                  setSelected([])
                }}>
                <option disabled value="">Pin a whole workspace…</option>
                {workspaces.filter(name => !settings.excludedWorkspaces.includes(name)).map(name => <option key={name}>{name}</option>)}
              </select>
              {picked.length > 0 && (
                <fieldset className="space-y-3 rounded-md border p-3 text-sm">
                  <legend className="px-1 font-medium">Document types</legend>
                  {picked.map(p => <div key={JSON.stringify(p)} className="break-all font-mono text-xs">{p.workspaceName} · {p.wholeWorkspace ? 'Whole workspace' : `${p.treeName} · ${p.path}`}</div>)}
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant={!selected.length ? 'default' : 'outline'} aria-pressed={!selected.length} onClick={() => setSelected([])}>All types</Button>
                    {schemas.map(key => (
                      <Button key={key} size="sm" title={key} aria-pressed={selected.includes(key)}
                        variant={selected.includes(key) ? 'default' : 'outline'}
                        onClick={() => setSelected(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key])}>
                        {schemaMeta(key).label}
                      </Button>
                    ))}
                  </div>
                  <Button size="sm" disabled={busy} onClick={pinSelection}>Pin selection</Button>
                  <Button size="sm" variant="ghost" onClick={() => setPicked([])}>Cancel</Button>
                </fieldset>
              )}
              {Object.entries(warming).filter(([id]) => !scopes.some(scope => scope.id === id)).map(([id, p]) => (
                <p key={id} role="status" className="text-sm">Pinning {p.done}/{p.total} · {formatBytes(p.bytes)}</p>
              ))}
            </div>
            <ul className="space-y-1">
              {scopes.map((scope) => {
                const progress = warming[scope.id]
                return (
                  <li
                    key={scope.id}
                    className="flex items-center gap-3 rounded-md border border-input px-3 py-2 text-sm"
                  >
                    <span className="flex-1 truncate font-mono text-xs sm:text-sm">
                      {scope.schema && <strong>{schemaMeta(scope.schema).label} · </strong>}
                      {scope.wholeWorkspace && 'Whole workspace · '}{scope.workspaceRef}://{scope.path.replace(/^\//, '')}
                      {scope.treeName && scope.treeName !== DEFAULT_WORKSPACE_TREE_NAME && (
                        <span className="ml-1.5 rounded bg-muted px-1 py-0.5 font-sans text-[10px] text-muted-foreground">{scope.treeName}</span>
                      )}
                    </span>
                    {progress ? (
                      <span className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        {progress.total > 0 ? `${progress.done}/${progress.total} · ${formatBytes(progress.bytes)}` : 'listing…'}
                      </span>
                    ) : (
                      <>
                        <span className="text-xs text-muted-foreground">
                          {scope.documents != null && `${scope.documents} docs · `}{formatBytes(scope.bytes)}{scope.truncated ? ' (budget reached)' : ''}{scope.failed ? ` (${scope.failed} incomplete)` : ''}
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy} onClick={() => handleWarm(scope)}
                          aria-label={`Re-warm ${scope.id}`}
                          title="Re-warm: re-resolve the scope and download anything new"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="sm" disabled={busy} onClick={() => handleRemoveScope(scope.id)} aria-label={`Unpin ${scope.id}`}>
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    )}
                  </li>
                )
              })}
              {scopes.length === 0 && (
                <li className="rounded-md border border-dashed border-input px-3 py-4 text-center text-sm text-muted-foreground">
                  Nothing pinned — everything relies on browse-caching and LRU
                </li>
              )}
            </ul>
          </section>

          <section>
            <SectionHeading
              title="Workspace caching"
              description="Excluded workspaces are never cached — not even as you browse — and are not served from cache."
            />
            <ul className="space-y-1">
              {workspaces.map((name) => {
                const excluded = settings.excludedWorkspaces.includes(name)
                return (
                  <li
                    key={name}
                    className="flex items-center gap-3 rounded-md border border-input px-3 py-2 text-sm"
                  >
                    <span className={cn('flex-1 truncate', excluded && 'text-muted-foreground line-through')}>{name}</span>
                    {excluded && <Ban className="h-3.5 w-3.5 text-muted-foreground" />}
                    <Button
                      variant={excluded ? 'outline' : 'ghost'}
                      size="sm"
                      disabled={busy} onClick={() => toggleWorkspaceExcluded(name)}
                    >
                      {excluded ? 'Include' : 'Exclude'}
                    </Button>
                  </li>
                )
              })}
            </ul>
          </section>
        </>
      )}

      {pickerOpen && (
        <LinkToSidePanel onClose={() => setPickerOpen(false)}>
          <LinkToCard
            sizeClassName={LINK_TO_SIDE_SIZE}
            title="Pin for offline…"
            confirmLabel="Choose types…"
            onConfirmAll={paths => { setPicked(paths); setSelected([]); setPickerOpen(false) }}
            onClose={() => setPickerOpen(false)}
          />
        </LinkToSidePanel>
      )}
    </div>
  )
}

function SectionHeading({ title, description }: { title: string; description: string }) {
  return (
    <div className="mb-4">
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="text-sm text-muted-foreground">{description}</p>
    </div>
  )
}
