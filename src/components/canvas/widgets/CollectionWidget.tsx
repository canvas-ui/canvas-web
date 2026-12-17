import { useEffect, useState } from 'react'
import { Library, Settings2 } from 'lucide-react'
import { widgetProblems } from '@augmentd-labs/canvas-protocol'
import { DocumentList } from '@/components/common/document-list'
import { DocumentSourcePicker } from '@/components/common/document-source-picker'
import { Button } from '@/components/ui/button'
import { collectionAt, type CollectionConfig, type FolderSources } from '@/services/collection'
import { listWorkspaceBitmaps } from '@/services/workspace'
import type { Document } from '@/types/workspace'
import { registerWidget } from '../widget-registry'
import type { WidgetProps } from '../widget-types'

function Settings({ canvas, config, setConfig, close }: WidgetProps & { close: () => void }) {
  const [draft, setDraft] = useState<CollectionConfig>(config)
  const [options, setOptions] = useState<{ sources: FolderSources; bitmaps: string[] }>()
  const [error, setError] = useState('')
  const { workspaceId, treeName, path, layerId } = canvas
  useEffect(() => {
    let active = true
    Promise.all([collectionAt({ workspaceId, treeName, path, layerId }).sources(), listWorkspaceBitmaps(workspaceId)])
      .then(([sources, bitmaps]) => { if (active) setOptions({ sources, bitmaps }) })
      .catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [workspaceId, treeName, path, layerId])

  return <form className="canvas-no-drag flex h-full flex-col gap-3 text-sm" onSubmit={event => {
    event.preventDefault()
    const next = { ...draft, title: draft.title?.trim() || 'Collection', tag: draft.tag?.trim() }
    if (!next.tag) delete next.tag
    if (!next.documentType) delete next.documentType
    const [problem] = widgetProblems('collection', next)
    if (problem) return setError(problem)
    setConfig(next)
    close()
  }}>
    <div className="grid gap-3 overflow-auto px-2">
      <label className="grid gap-1">Collection name
        <input className="rounded border bg-background p-1.5" maxLength={100} value={draft.title ?? ''}
          onChange={event => setDraft({ ...draft, title: event.target.value })} />
      </label>
      {draft.title?.trim() && !draft.tag && <button type="button" className="text-left text-xs underline" onClick={() => setDraft({ ...draft, tag: draft.title })}>Use collection name as tag</button>}
      {options ? <DocumentSourcePicker {...options} value={draft} onChange={patch => setDraft({ ...draft, ...patch })} /> : !error && 'Loading folders…'}
      <label>Default view <select className="rounded border bg-background p-1" value={draft.viewMode ?? 'tile'} onChange={event => setDraft({ ...draft, viewMode: event.target.value as CollectionConfig['viewMode'] })}>
        <option value="tile">Tiles</option><option value="card">Cards</option><option value="table">Table</option>
      </select></label>
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="flex gap-2"><Button size="sm" disabled={!options}>Apply</Button><Button size="sm" variant="ghost" type="button" onClick={close}>Cancel</Button></div>
  </form>
}

function Collection(props: WidgetProps) {
  const { canvas } = props
  const config: CollectionConfig = props.config
  const [editing, setEditing] = useState(false)
  const [browse, setBrowse] = useState(false)
  const [page, setPage] = useState(1)
  const [revision, refresh] = useState(0)
  const [selection, select] = useState<number[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<{ parent: string; documents: Document[]; totalCount: number }>()
  const { workspaceId, treeName, path, layerId } = canvas
  const pageSize = config.pageSize ?? 50

  useEffect(() => {
    let active = true
    collectionAt({ workspaceId, treeName, path, layerId }).list(config, page, browse)
      .then(data => {
        if (!active) return
        if (!data.documents.length && page > 1) setPage(Math.max(1, Math.ceil(data.totalCount / pageSize)))
        else setResult(data)
      })
      .catch(err => { if (active) setError(err.message) })
    return () => { active = false }
  }, [workspaceId, treeName, path, layerId, config, page, pageSize, browse, revision])

  function navigate(next: number, picking = browse) {
    select([])
    setError('')
    setResult(undefined)
    setPage(next)
    setBrowse(picking)
    refresh(n => n + 1)
  }

  async function changeTag() {
    setSaving(true)
    try {
      await collectionAt(canvas).tag(config, selection, browse ? 'add' : 'remove')
      navigate(1, false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tag update failed')
    } finally { setSaving(false) }
  }

  if (editing) return <Settings {...props} close={() => { setEditing(false); select([]) }} />
  return <div className="flex h-full flex-col">
    <div className="canvas-no-drag flex flex-wrap items-center gap-1 border-b pb-1 text-xs">
      <strong className="mr-auto truncate">{config.title || 'Collection'}</strong>
      {config.tag && <span className="truncate text-muted-foreground">#{config.tag}</span>}
      {!canvas.readOnly && <>
        {config.tag && <Button size="sm" variant="outline" disabled={saving} onClick={() => navigate(1, !browse)}>{browse ? 'Cancel' : 'Choose documents'}</Button>}
        {config.tag && selection.length > 0 && <Button size="sm" disabled={saving} onClick={changeTag}>{browse ? 'Add tag' : 'Remove tag'} ({selection.length})</Button>}
        <Button size="icon" variant="ghost" disabled={saving} aria-label="Collection settings" onClick={() => setEditing(true)}><Settings2 /></Button>
      </>}
    </div>
    {error && <div role="alert" className="p-2 text-sm">{error} <button className="underline" onClick={() => navigate(page)}>Retry</button></div>}
    {result ? <div className="min-h-0 flex-1 overflow-auto">
      <DocumentList documents={result.documents} isLoading={false} workspaceId={workspaceId} contextPath={result.parent}
        treeName={treeName} viewMode={config.viewMode ?? 'tile'} allowViewToggle totalCount={result.totalCount}
        currentPage={page} pageSize={pageSize} onPageSizeChange={canvas.readOnly ? undefined : size => props.setConfig({ ...config, pageSize: size })}
        onPageChange={next => navigate(next)} onSelectionChange={select} />
    </div> : !error && <p className="p-2 text-sm">Loading collection…</p>}
  </div>
}

function CollectionWidget(props: WidgetProps) {
  const { workspaceId, treeName, layerId, path, interactive } = props.canvas
  if (interactive === false) return <p>Open the workspace to view this collection.</p>
  return <Collection key={JSON.stringify([workspaceId, treeName, layerId, path, props.config])} {...props} />
}

registerWidget({ type: 'collection', icon: Library, component: CollectionWidget })
