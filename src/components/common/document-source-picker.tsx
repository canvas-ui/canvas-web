import { useId, useState } from 'react'
import { featuresToTags } from '@/components/toolbox/add/tags'
import { documentTypeKeys, schemaMeta } from '@/lib/schema-meta'
import type { CollectionConfig, FolderSources } from '@/services/collection'

const media = new Map([['data/mime/image', 'Images'], ['data/mime/video', 'Videos'], ['data/mime/audio', 'Audio']])

type Source = Pick<CollectionConfig, 'documentType' | 'folders' | 'tag' | 'recursive'>

export function DocumentSourcePicker({ sources, bitmaps, value, onChange }: {
  sources: FolderSources
  bitmaps: string[]
  value: Source
  onChange: (patch: Source) => void
}) {
  const tagList = useId()
  const [filter, setFilter] = useState('')
  const selected = value.folders ?? []
  const available = new Set(sources.folders)
  const folders = new Set([...selected, ...sources.folders])
  const types = new Set([...media.keys(), ...documentTypeKeys(bitmaps), value.documentType])
  return <>
    <label className="grid gap-1">Tag
      <input className="rounded border bg-background p-1.5" list={tagList} maxLength={100}
        placeholder="All tags, or enter a new tag" value={value.tag ?? ''}
        onChange={event => onChange({ tag: event.target.value })} />
      <datalist id={tagList}>{featuresToTags(bitmaps).sort().map(tag => <option key={tag} value={tag} />)}</datalist>
    </label>
    <label className="grid gap-1">Document type
      <select className="rounded border bg-background p-1.5" value={value.documentType ?? ''}
        onChange={event => onChange({ documentType: event.target.value || undefined })}>
        <option value="">All documents</option>
        {[...types].map(key => key && <option key={key} value={key}>{media.get(key) ?? schemaMeta(key).label}</option>)}
      </select>
    </label>
    <fieldset className="grid min-w-0 gap-2">
      <legend className="mb-1 break-all">Source · {sources.parent}</legend>
      {sources.treeType === 'directory'
        ? <label><input type="checkbox" checked={!!value.recursive} onChange={event => onChange({ recursive: event.target.checked })} /> Include subfolders</label>
        : <p className="text-muted-foreground">Context paths already include their subfolders.</p>}
      {folders.size > 0 && <>
        <label><input type="radio" checked={!selected.length} onChange={() => onChange({ folders: [] })} /> Use parent folder</label>
        <input aria-label="Filter subfolders" className="rounded border bg-background p-1.5" placeholder="Find subfolders to use instead" value={filter} onChange={event => setFilter(event.target.value)} />
        <div className="max-h-40 overflow-auto">
          {[...folders].filter(folder => folder.toLowerCase().includes(filter.toLowerCase())).map(folder =>
            <label key={folder} className="flex items-center gap-2 break-all py-1">
              <input type="checkbox" checked={selected.includes(folder)} onChange={event => onChange({
                folders: event.target.checked ? [...selected, folder] : selected.filter(item => item !== folder),
              })} />
              {folder}{!available.has(folder) && ' (unavailable)'}
            </label>)}
        </div>
      </>}
    </fieldset>
  </>
}
