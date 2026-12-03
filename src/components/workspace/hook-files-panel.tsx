import { useEffect, useState } from 'react'
import { Plus, Save, Trash2, RefreshCw, Power, PowerOff, BookOpen, Maximize2, Minimize2, Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { CodeEditor } from '@/components/ui/code-editor'
import { useToast } from '@/components/ui/use-toast'
import {
  listHooks, getHook, saveHook, deleteHook, groupHooksByEvent, isHookEnabled, isExampleHook, setHookEnabled, getHooksMeta, generateHook,
  runHook, backfillHook, hookEventOf,
  type HookFile, type HooksMeta,
} from '@/services/hooks'
import { listScripts, getScript, saveScript, deleteScript } from '@/services/scripts'
import { useEscapeClose } from '@/hooks/useEscapeClose'
import { Segmented } from '@/components/ui/segmented'

type HookFileKind = 'hooks' | 'scripts'

const NEW_SCRIPT_TEMPLATE = `#!/usr/bin/env bash
# Called from a hook via: spawn('bash', [script, ...args])
set -euo pipefail
`

/**
 * The code side of automation: JavaScript hooks that run on workspace events,
 * the shell scripts they call, and the raw rules file.
 */
export function HookFilesPanel({ workspaceId, batchLimit, initialKind = 'hooks', initialFile }: {
  workspaceId: string
  /** Documents a manual run of a document hook covers. */
  batchLimit: number
  initialKind?: HookFileKind
  /** Open this file on load, e.g. `rules.json`. */
  initialFile?: string
}) {
  const { showToast } = useToast()
  const [section, setSection] = useState<HookFileKind>(initialKind)
  const [showReference, setShowReference] = useState(false)
  const [files, setFiles] = useState<HookFile[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [selected, setSelected] = useState<string | null>(null)
  const [content, setContent] = useState('')
  const [isDirty, setIsDirty] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [showNew, setShowNew] = useState(false)
  const [meta, setMeta] = useState<HooksMeta | null>(null)
  const [newEvent, setNewEvent] = useState('document.inserted')
  const [newName, setNewName] = useState('')
  const [newActions, setNewActions] = useState<string[]>([])
  const [isCreating, setIsCreating] = useState(false)
  const [isMaximized, setIsMaximized] = useState(false)
  const [runningPath, setRunningPath] = useState<string | null>(null)

  // Esc leaves the maximized editor through the shared overlay stack, so an
  // overlay opened above it closes first.
  useEscapeClose(() => setIsMaximized(false), isMaximized)

  const svc = section === 'scripts'
    ? { get: getScript, save: saveScript, del: deleteScript }
    : { get: getHook, save: saveHook, del: deleteHook }

  const [reloads, setReloads] = useState(0)
  useEffect(() => {
    let cancelled = false
    const list = section === 'scripts' ? listScripts : listHooks
    list(workspaceId)
      .then((found) => { if (!cancelled) setFiles(found) })
      .catch(() => { if (!cancelled) showToast({ title: 'Error', description: `Failed to load ${section}`, variant: 'destructive' }) })
      .finally(() => { if (!cancelled) setIsLoading(false) })
    return () => { cancelled = true }
  }, [workspaceId, section, reloads, showToast])
  const loadFiles = () => { setIsLoading(true); setReloads((n) => n + 1) }

  // A file asked for from outside (the rules file from the Rules tab) opens once.
  useEffect(() => {
    if (!initialFile) return
    let cancelled = false
    getHook(workspaceId, initialFile)
      .then((text) => { if (!cancelled) { setSelected(initialFile); setContent(text); setIsDirty(false) } })
      .catch(() => { if (!cancelled) showToast({ title: 'Error', description: `Failed to open ${initialFile}`, variant: 'destructive' }) })
    return () => { cancelled = true }
  }, [workspaceId, initialFile, showToast])

  const switchSection = (next: HookFileKind) => {
    if (next === section) return
    if (isDirty && !confirm('Discard unsaved changes?')) return
    setSection(next)
    setIsLoading(true)
    setSelected(null)
    setContent('')
    setIsDirty(false)
    setShowNew(false)
  }

  const openFile = async (path: string) => {
    if (isDirty && !confirm('Discard unsaved changes?')) return
    try {
      setSelected(path)
      setContent(await svc.get(workspaceId, path))
      setIsDirty(false)
    } catch {
      showToast({ title: 'Error', description: `Failed to open ${path}`, variant: 'destructive' })
    }
  }

  const save = async () => {
    if (!selected) return
    try {
      setIsSaving(true)
      await svc.save(workspaceId, selected, content)
      setIsDirty(false)
      showToast({ title: 'Saved', description: `${selected} saved` })
      loadFiles()
    } catch {
      showToast({ title: 'Error', description: `Failed to save ${selected}`, variant: 'destructive' })
    } finally {
      setIsSaving(false)
    }
  }

  const toggle = async (path: string) => {
    const enabled = isHookEnabled(path)
    try {
      const next = await setHookEnabled(workspaceId, path, !enabled)
      if (selected === path) setSelected(next)
      loadFiles()
      showToast({ title: enabled ? 'Disabled' : 'Enabled', description: next })
    } catch {
      showToast({ title: 'Error', description: `Failed to toggle ${path}`, variant: 'destructive' })
    }
  }

  // Run a hook by hand. Document-shaped hooks (document.*) get a backfill —
  // real documents, one run each, `batchLimit` of them; anything else
  // (started, tree.*, …) gets one synthesized run via /hooks/run.
  const run = async (path: string) => {
    const event = hookEventOf(path)
    if (!event) return
    if (!isHookEnabled(path) && !confirm(`${path} is disabled. Run it anyway?`)) return
    const documentShaped = event.startsWith('document.')
    if (documentShaped && !confirm(`Run ${path} against up to ${batchLimit} existing documents (event ${event})?`)) return
    setRunningPath(path)
    try {
      if (documentShaped) {
        const res = await backfillHook(workspaceId, { hookFile: path, event, limit: batchLimit })
        showToast({
          title: 'Run finished',
          description: `${res.processed} documents processed, ${res.failed} failed. Details are under Activity.`,
          ...(res.failed ? { variant: 'destructive' as const } : {}),
        })
      } else {
        const res = await runHook(workspaceId, { hookFile: path, event })
        showToast({
          title: res.status === 'error' ? 'Run failed' : 'Run finished',
          description: res.status === 'error' ? `${path}: ${res.error || 'details are under Activity'}` : `${path} → ${res.status}${res.durationMs != null ? ` in ${res.durationMs}ms` : ''}`,
          ...(res.status === 'error' ? { variant: 'destructive' as const } : {}),
        })
      }
    } catch (error) {
      showToast({ title: 'Run failed', description: error instanceof Error ? error.message : 'Unknown error', variant: 'destructive' })
    } finally {
      setRunningPath(null)
    }
  }

  const remove = async (path: string) => {
    if (!confirm(`Delete ${section === 'hooks' ? 'hook' : 'script'} ${path}?`)) return
    try {
      await svc.del(workspaceId, path)
      if (selected === path) { setSelected(null); setContent(''); setIsDirty(false) }
      loadFiles()
      showToast({ title: 'Deleted', description: `${path} deleted` })
    } catch {
      showToast({ title: 'Error', description: `Failed to delete ${path}`, variant: 'destructive' })
    }
  }

  const loadMeta = async () => {
    if (meta) return
    try {
      setMeta(await getHooksMeta(workspaceId))
    } catch {
      showToast({ title: 'Error', description: 'Failed to load hook metadata', variant: 'destructive' })
    }
  }

  const openWizard = async () => {
    setShowNew(!showNew)
    if (section === 'hooks') await loadMeta()
  }

  const toggleReference = async () => {
    setShowReference(!showReference)
    await loadMeta()
  }

  const createScript = async () => {
    const name = newName.trim().replace(/^\/+/, '')
    if (!name) {
      showToast({ title: 'Error', description: 'Give the script a name (e.g. on-image.sh)', variant: 'destructive' })
      return
    }
    try {
      setIsCreating(true)
      await saveScript(workspaceId, name, NEW_SCRIPT_TEMPLATE)
      setShowNew(false)
      setNewName('')
      loadFiles()
      await openFile(name)
    } catch {
      showToast({ title: 'Error', description: 'Failed to create script', variant: 'destructive' })
    } finally {
      setIsCreating(false)
    }
  }

  const toggleAction = (id: string) => {
    setNewActions((prev) => prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id])
  }

  const createHook = async () => {
    if (!newName.trim()) {
      showToast({ title: 'Error', description: 'Give the hook a name', variant: 'destructive' })
      return
    }
    try {
      setIsCreating(true)
      const { path } = await generateHook(workspaceId, {
        event: newEvent,
        name: newName.trim(),
        actions: newActions,
      })
      setShowNew(false)
      setNewName('')
      setNewActions([])
      loadFiles()
      await openFile(path)
      showToast({ title: 'Created', description: `${path}. Edit the TODOs, then enable it` })
    } catch {
      showToast({ title: 'Error', description: 'Failed to create hook', variant: 'destructive' })
    } finally {
      setIsCreating(false)
    }
  }


  const groups = section === 'hooks' ? groupHooksByEvent(files) : { scripts: files }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-[1_1_18rem]">
          <Segmented<HookFileKind>
            value={section}
            onChange={switchSection}
            options={[{ value: 'hooks', label: 'Hooks' }, { value: 'scripts', label: 'Scripts' }]}
          />
          <p className="mt-2 text-sm text-muted-foreground">
            {section === 'hooks'
              ? 'JavaScript that runs when something happens in the workspace, for what a rule cannot express. The rules file is here too.'
              : 'Shell scripts a hook or a rule can call.'}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" onClick={loadFiles} title="Reload">
            <RefreshCw className="mr-1.5 h-4 w-4" /> Reload
          </Button>
          <Button size="sm" variant="ghost" onClick={toggleReference} title="What a hook can call, and what it can ask about a document">
            <BookOpen className="mr-1.5 h-4 w-4" /> Reference
          </Button>
          <Button size="sm" variant="outline" onClick={openWizard}>
            <Plus className="mr-2 h-4 w-4" /> {section === 'hooks' ? 'New hook' : 'New script'}
          </Button>
        </div>
      </div>

      {showReference && meta && (
        <div className="border rounded-lg p-4 space-y-4 bg-muted/30 text-sm">
          <div>
            <h4 className="font-medium mb-2">Hook context (<span className="font-mono">ctx</span>)</h4>
            <div className="space-y-2">
              {meta.contextApi?.map((entry) => (
                <div key={entry.name}>
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">{entry.signature}</code>
                  <p className="text-xs text-muted-foreground mt-0.5">{entry.description}</p>
                </div>
              ))}
            </div>
          </div>
          <div>
            <h4 className="font-medium mb-2">Classifier (<span className="font-mono">const c = ctx.classify()</span>)</h4>
            <div className="flex flex-wrap gap-1">
              {meta.classifier.predicates.map((p) => (
                <code key={p} className="rounded bg-muted px-1 py-0.5 font-mono text-xs">{p}</code>
              ))}
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              Fields: {meta.classifier.fields.map((f) => <code key={f} className="font-mono">{f} </code>)}
              (never throws; all predicates are false for a null/unknown document).
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            Full reference: <span className="font-mono">docs/hooks.md</span> in the server repo.
          </p>
        </div>
      )}

      {showNew && section === 'scripts' && (
        <div className="border rounded-lg p-3 flex gap-2 items-center bg-muted/50">
          <Input
            placeholder="on-image.sh"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="font-mono text-sm"
          />
          <Button size="sm" onClick={createScript} disabled={isCreating}>Create</Button>
          <Button size="sm" variant="outline" onClick={() => setShowNew(false)}>Cancel</Button>
        </div>
      )}

      {showNew && section === 'hooks' && (
        <div className="border rounded-lg p-4 space-y-3 bg-muted/50">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-muted-foreground block mb-1">
                1. When (event)
              </label>
              <select
                className="w-full h-9 rounded-md border bg-background px-2 font-mono text-sm outline-none focus:ring-2 focus:ring-ring"
                value={newEvent}
                onChange={(e) => setNewEvent(e.target.value)}
              >
                {(meta?.events ?? []).map((event) => (
                  <option key={event.name} value={event.name}>
                    {event.name}: {event.description}
                  </option>
                ))}
              </select>
              {meta && (
                <p className="text-xs text-muted-foreground mt-1 font-mono">
                  payload: {meta.events.find((e) => e.name === newEvent)?.payload}
                </p>
              )}
              <label className="text-xs font-semibold text-muted-foreground block mt-3 mb-1">
                2. Name
              </label>
              <Input
                placeholder="my-hook"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="font-mono text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground block mb-1">
                3. Then (actions; pick any)
              </label>
              <div className="space-y-1 max-h-52 overflow-auto pr-1">
                {(meta?.actions ?? []).map((action) => (
                  <label
                    key={action.id}
                    className="flex items-start gap-2 text-sm rounded px-2 py-1 hover:bg-muted cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={newActions.includes(action.id)}
                      onChange={() => toggleAction(action.id)}
                    />
                    <span>
                      <span className="font-medium">{action.label}</span>
                      <span className="block text-xs text-muted-foreground">{action.description}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={createHook} disabled={isCreating || !meta}>
              {isCreating ? 'Creating…' : 'Create skeleton'}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setShowNew(false)}>Cancel</Button>
            <p className="text-xs text-muted-foreground">
              Creates a disabled skeleton. Edit the TODOs, then enable it. Simple match→action
              automations can also go into <span className="font-mono">rules.json</span> (no code).
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="md:col-span-1 border rounded-lg p-2 max-h-[480px] overflow-auto">
          {isLoading ? (
            <p className="text-sm text-muted-foreground p-2">Loading...</p>
          ) : files.length === 0 ? (
            <p className="text-sm text-muted-foreground p-2">No hooks yet.</p>
          ) : (
            Object.entries(groups).map(([event, eventFiles]) => (
              <div key={event} className="mb-2">
                <div className="text-xs font-semibold text-muted-foreground px-2 py-1">{event}</div>
                {eventFiles.map((file) => {
                  const enabled = isHookEnabled(file.path)
                  return (
                  <div
                    key={file.path}
                    className={`flex items-center justify-between gap-2 rounded px-2 py-1 cursor-pointer text-sm ${selected === file.path ? 'bg-muted' : 'hover:bg-muted/50'} ${enabled ? '' : 'opacity-50'}`}
                    onClick={() => openFile(file.path)}
                  >
                    {/* The heading above names the folder, so the row shows the file. */}
                    <span className="flex min-w-0 items-center gap-1.5 font-mono" title={file.path}>
                      <span className="truncate">{file.path.startsWith(`${event}/`) ? file.path.slice(event.length + 1) : file.path}</span>
                      {section === 'hooks' && isExampleHook(file.path) && (
                        <span className="text-[10px] uppercase tracking-wide rounded bg-muted-foreground/15 px-1 py-0.5 text-muted-foreground shrink-0">
                          example
                        </span>
                      )}
                    </span>
                    <div className="flex shrink-0 items-center">
                      {section === 'hooks' && hookEventOf(file.path) && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 w-6 p-0 touch-target"
                        title={hookEventOf(file.path)?.startsWith('document.') ? `Run against up to ${batchLimit} existing documents` : 'Run now'}
                        disabled={runningPath !== null}
                        onClick={(e) => { e.stopPropagation(); run(file.path) }}
                      >
                        <Play className={`h-3 w-3 ${runningPath === file.path ? 'animate-pulse' : ''}`} />
                      </Button>
                      )}
                      {section === 'hooks' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 w-6 p-0 touch-target"
                        title={enabled ? 'Disable' : 'Enable'}
                        onClick={(e) => { e.stopPropagation(); toggle(file.path) }}
                      >
                        {enabled ? <Power className="h-3 w-3" /> : <PowerOff className="h-3 w-3 text-muted-foreground" />}
                      </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 w-6 p-0 text-destructive hover:text-destructive touch-target"
                        onClick={(e) => { e.stopPropagation(); remove(file.path) }}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                  )
                })}
              </div>
            ))
          )}
        </div>

        <div className={isMaximized
          ? 'fixed inset-0 z-50 bg-background p-4 flex flex-col'
          : 'md:col-span-2 border rounded-lg p-2 flex flex-col'}
        >
          {selected ? (
            <>
              <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="font-mono text-sm truncate">{selected}{isDirty ? ' •' : ''}</span>
                <div className="flex items-center gap-1">
                  {section === 'hooks' && hookEventOf(selected) && (
                    <>
                      <Button
                        size="sm" variant="outline" className="h-8"
                        title={isHookEnabled(selected) ? 'Disable this hook (renames it with a disabled- prefix)' : 'Enable this hook (strips the prefix)'}
                        onClick={() => toggle(selected)}
                      >
                        {isHookEnabled(selected)
                          ? <><Power className="mr-1.5 h-3.5 w-3.5" /> Enabled</>
                          : <><PowerOff className="mr-1.5 h-3.5 w-3.5 text-muted-foreground" /> Disabled</>}
                      </Button>
                      <Button
                        size="sm" variant="outline" className="h-8"
                        title="Run this hook now"
                        disabled={runningPath !== null || isDirty}
                        onClick={() => run(selected)}
                      >
                        <Play className={`mr-1.5 h-3.5 w-3.5 ${runningPath === selected ? 'animate-pulse' : ''}`} /> Run
                      </Button>
                    </>
                  )}
                  <Button size="sm" onClick={save} disabled={isSaving || !isDirty}>
                    <Save className="mr-2 h-4 w-4" /> Save
                  </Button>
                  <Button
                    size="sm" variant="ghost" className="h-8 w-8 p-0"
                    title={isMaximized ? 'Exit full screen (Esc)' : 'Edit full screen'}
                    onClick={() => setIsMaximized(!isMaximized)}
                  >
                    {isMaximized ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
              <div className={`flex-1 overflow-auto rounded border text-sm ${isMaximized ? '' : 'min-h-[400px] max-h-viewport-pane'}`}>
                <CodeEditor
                  value={content}
                  path={selected}
                  onChange={(next) => { setContent(next); setIsDirty(true) }}
                />
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground min-h-[400px]">
              Select a {section === 'hooks' ? 'hook' : 'script'} to edit, or create a new one.
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
