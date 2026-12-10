import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '@iconify/react'
import { LayerIconPicker } from '@/components/menu/shared/LayerIconPicker'
import { DEFAULT_FOLDER_ICON, getLayerStyle, mergeLayerStyle, type LayerStyle } from '@/lib/layer-style'
import { visibleAccentColor } from '@/utils/color'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useEscapeClose } from '@/hooks/useEscapeClose'
import { getWorkspacePathInfo, updateWorkspacePath, type PathInstructions } from '@/services/workspace'

const textareaClass = 'min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring'

/**
 * Edit a folder's label, description, icon, color and instructions. Description is for
 * people; instructions tell agents what belongs here (and below), e.g.
 * "Store invoices only; no receipts or bank statements."
 */
export function EditFolderDialog({ workspaceName, treeName, path, onClose, onSaved }: {
  workspaceName: string
  treeName: string
  path: string
  onClose: () => void
  onSaved?: () => void
}) {
  const [info, setInfo] = useState<PathInstructions | null>(null)
  const [label, setLabel] = useState('')
  const [description, setDescription] = useState('')
  const [instructions, setInstructions] = useState('')
  const [style, setStyle] = useState<LayerStyle>({})
  const [styleChanged, setStyleChanged] = useState(false)
  const [picker, setPicker] = useState<{ x: number; y: number } | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  useEscapeClose(onClose, !picker)

  useEffect(() => {
    let cancelled = false
    getWorkspacePathInfo(workspaceName, path, treeName).then(loaded => {
      if (cancelled) return
      setInfo(loaded)
      setLabel(loaded.label || '')
      setDescription(loaded.description || '')
      setInstructions(loaded.instructions || '')
      setStyle(getLayerStyle({ name: loaded.name, label: loaded.label ?? undefined, color: loaded.color, metadata: loaded.metadata }))
    }).catch(err => { if (!cancelled) setError(err instanceof Error ? err.message : String(err)) })
    return () => { cancelled = true }
  }, [workspaceName, treeName, path])

  const inherited = (info?.effectiveInstructions || []).filter(entry => entry.path !== path)
  const name = path.split('/').filter(Boolean).pop() || '/'

  const save = async () => {
    if (!info) return
    setSaving(true)
    setError('')
    try {
      const changes: Record<string, unknown> = {}
      if (label.trim() !== (info.label || '')) changes.label = label.trim()
      if (description.trim() !== (info.description || '')) changes.description = description.trim()
      if (instructions.trim() !== (info.instructions || '')) changes.instructions = instructions.trim() || null
      // Icon and color live in metadata.ui; instructions are merged over it server-side.
      if (styleChanged) changes.metadata = mergeLayerStyle(info.metadata, { icon: style.icon ?? '', color: style.color ?? '' })
      if (Object.keys(changes).length) await updateWorkspacePath(workspaceName, path, changes, treeName)
      window.dispatchEvent(new CustomEvent('workspace:tree:refresh', { detail: { workspaceName } }))
      onSaved?.()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return createPortal(<>
    <div className="fixed inset-0 z-dialog flex items-center justify-center bg-scrim p-4" onClick={onClose}>
      <section role="dialog" aria-modal="true" aria-labelledby="edit-folder-title"
        className="max-h-viewport-modal w-full max-w-lg space-y-4 overflow-y-auto rounded-(--panel-radius) border bg-background p-5 shadow-elevation-4"
        onClick={e => e.stopPropagation()}>
        <div className="space-y-1">
          <h2 id="edit-folder-title" className="font-semibold">Edit folder</h2>
          <p className="break-all font-mono text-xs text-muted-foreground">{treeName}:{path}</p>
        </div>
        <form className="space-y-4" onSubmit={e => { e.preventDefault(); void save() }}>
          <div className="space-y-1.5">
            <label htmlFor="edit-folder-label" className="text-sm font-medium">Label</label>
            <Input id="edit-folder-label" value={label} placeholder={name} disabled={!info || info.locked} onChange={e => setLabel(e.target.value)} />
          </div>
          <div className="flex items-center gap-3">
            <button type="button" disabled={!info}
              onClick={e => { const r = e.currentTarget.getBoundingClientRect(); setPicker({ x: r.left, y: r.bottom + 4 }) }}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border hover:bg-accent disabled:opacity-50"
              style={visibleAccentColor(style.color) ? { backgroundColor: `${visibleAccentColor(style.color)}22` } : undefined}
              aria-label="Change icon and color" title="Change icon and color">
              <Icon icon={style.icon || DEFAULT_FOLDER_ICON} width={22} height={22} color={visibleAccentColor(style.color)} />
            </button>
            <div className="min-w-0 text-sm">
              <p className="font-medium">Icon and color</p>
              <p className="text-xs text-muted-foreground">{style.color ? style.color : 'No color'}{style.icon ? ` · ${style.icon}` : ''}</p>
            </div>
            {(style.icon || style.color) && (
              <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={() => { setStyle({}); setStyleChanged(true) }}>Reset</Button>
            )}
          </div>
          <div className="space-y-1.5">
            <label htmlFor="edit-folder-description" className="text-sm font-medium">Description</label>
            <textarea id="edit-folder-description" className={textareaClass} value={description} disabled={!info || info.locked}
              placeholder="What this folder is for" onChange={e => setDescription(e.target.value)} />
            {info?.locked && <p className="text-xs text-muted-foreground">This folder is locked: its label and description cannot change. Instructions can.</p>}
          </div>
          <div className="space-y-1.5">
            <label htmlFor="edit-folder-instructions" className="text-sm font-medium">Instructions for agents</label>
            <textarea id="edit-folder-instructions" className={textareaClass} value={instructions} disabled={!info}
              placeholder="e.g. Store invoices only; no receipts or bank statements."
              onChange={e => setInstructions(e.target.value)} />
            <p className="text-xs text-muted-foreground">Agents read these before filing documents here or in folders below. They never override permissions or what you ask an agent directly.</p>
            {inherited.length > 0 && (
              <div className="space-y-1 rounded-md border bg-muted/40 p-2">
                <p className="text-xs font-medium text-muted-foreground">Also applies here, from folders above:</p>
                {inherited.map(entry => (
                  <p key={entry.path} className="text-xs"><span className="font-mono text-muted-foreground">{entry.path}</span> {entry.instructions}</p>
                ))}
              </div>
            )}
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!info || saving}>{saving ? 'Saving…' : 'Save'}</Button>
          </div>
        </form>
      </section>
    </div>
    {/* Outside the backdrop: React events bubble through portals, and a click
        in the picker must not reach the backdrop's close handler. */}
    {picker && (
      <LayerIconPicker x={picker.x} y={picker.y} current={style}
        onChange={change => { setStyle(prev => ({ ...prev, ...change })); setStyleChanged(true) }}
        onClose={() => setPicker(null)} />
    )}
  </>, window.document.body,
  )
}
