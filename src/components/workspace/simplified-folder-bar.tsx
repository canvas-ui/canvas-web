import { useState } from 'react'
import { Columns2, FolderPlus, LayoutDashboard, Plus, Check, X } from 'lucide-react'
import { useTreeOperations } from '@/hooks/useTreeOperations'
import { useIsMobile } from '@/hooks/use-mobile'
import { openCanvasToSide } from '@/lib/screen'
import type { TreeNode } from '@/types/workspace'

interface Props {
  workspace: string
  tree: string
  path: string
  folder: TreeNode | null
  split: boolean
  onSplit: () => void
  onNewCanvas: () => void
  onNavigate: (path: string) => void
}

const action = 'inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-medium hover:bg-accent disabled:opacity-50'

export function SimplifiedFolderBar({ workspace, tree, path, folder, split, onSplit, onNewCanvas, onNavigate }: Props) {
  const { onInsertPath } = useTreeOperations({ workspaceId: workspace, treeName: tree })
  const mobile = useIsMobile()
  const [name, setName] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const canCreate = tree !== 'backends' && folder && folder.type !== 'canvas'
  const childPath = (leaf: string) => `${path === '/' ? '' : path}/${leaf}`
  const canvases = folder?.children?.filter(node => node.type === 'canvas') ?? []
  const cancel = () => { setName(null); setError('') }

  return <>
    <div className="@container/bar flex items-center gap-1 overflow-x-auto border-b px-2 py-1.5" role="group" aria-label="File browsing">
      {canCreate && <>
        <button type="button" title="New folder" className={action} onClick={() => setName('')}><FolderPlus className="size-4" /><span className="@max-[15rem]/bar:sr-only">New folder</span></button>
        <button type="button" title="New Canvas" className={action} onClick={onNewCanvas}><Plus className="size-4" /><span className="@max-[15rem]/bar:sr-only">New Canvas</span></button>
      </>}
      <span className="flex-1" />
      <button type="button" title={split ? 'Single view' : 'Split view'} aria-pressed={split} className={action + ' hidden border bg-background md:inline-flex aria-pressed:bg-primary/10 aria-pressed:text-primary'} onClick={onSplit}>
        <Columns2 className="size-4" /><span className="@max-[23rem]/bar:sr-only">{split ? 'Single view' : 'Split view'}</span>
      </button>
    </div>
    {name !== null && <form className="flex flex-wrap items-center gap-1 border-b p-2" onSubmit={async event => {
      event.preventDefault()
      const leaf = name.trim()
      if (saving) return
      if (!leaf || /[\\/]/.test(leaf) || leaf === '.' || leaf === '..') return setError('Enter a folder name without slashes.')
      if (folder?.children?.some(node => node.name === leaf)) return setError('That name is already in use.')
      setSaving(true)
      try {
        if (await onInsertPath(childPath(leaf))) cancel()
        else setError('Could not create the folder.')
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not create the folder.')
      } finally { setSaving(false) }
    }}>
      <input autoFocus aria-label="Folder name" className="min-w-0 flex-1 rounded-md border bg-background px-3 py-1.5 text-sm" placeholder="Folder name" value={name} disabled={saving}
        onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); cancel() } }}
        onChange={event => { setName(event.target.value); setError('') }} />
      <button className={action} disabled={saving || !name.trim()}><Check className="size-4" /> Create</button>
      <button type="button" className={action} disabled={saving} onClick={cancel} aria-label="Cancel"><X className="size-4" /></button>
      {error && <span role="alert" className="w-full text-xs text-destructive">{error}</span>}
    </form>}
    {canvases.length > 0 && <div className="flex gap-2 overflow-x-auto border-b px-3 py-2" role="group" aria-label="Canvases in this folder">
      {canvases.map(canvas => <button key={canvas.id} type="button" className={action + ' border bg-muted/40'} onClick={() => {
        const destination = childPath(canvas.name)
        if (mobile) onNavigate(destination)
        else openCanvasToSide({ workspace, tree, path: destination, label: canvas.label })
      }}>
        <LayoutDashboard className="size-4 text-primary" /> {canvas.label || canvas.name}
      </button>)}
    </div>}
  </>
}
