import { useEffect, useState, type ReactNode } from 'react'
import { ArrowRight, FolderOpen, SlidersHorizontal, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { listAgents, type Agent } from '@/services/agent'
import { DOWNLOAD_FILTERS, folderLabel, YOUTUBE_HOSTS, type DownloadFilter } from '@/lib/automation-preview'
import type { RuleForm } from './rule-builder'

interface Props {
  form: RuleForm
  change: (form: RuleForm) => void
  saveTo: ReactNode
  folders: boolean
  busy: boolean
  pick: (target: 'condition' | 'action' | 'storeFolder') => void
  review: () => void
  cancel: () => void
}

const select = 'h-10 w-full rounded-md border bg-background px-3 text-sm'

function Question({ label, children }: { label: string; children: ReactNode }) {
  return <div className="min-w-0 space-y-2"><div className="text-sm font-medium">{label}</div>{children}</div>
}

function Option({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-primary" checked={checked} onChange={e => onChange(e.target.checked)}/>{label}</label>
}

export function GuidedRule({ form, change, pick, saveTo, folders, busy, review, cancel }: Props) {
  const row = form.actions[0]
  const set = (patch: Partial<typeof row>) => change({ ...form, actions: [{ ...row, ...patch }, ...form.actions.slice(1)] })
  const source = form.conditions[0]?.value || ''
  const filter = form.guide === 'download'
  const pattern = form.conditions.find(c => c.field === 'urlRegex')?.value
  const kind: DownloadFilter = row.dlKind === 'page' ? 'page' : row.dlKind === 'video' ? 'video'
    : pattern === DOWNLOAD_FILTERS.images.regex ? 'images' : pattern === DOWNLOAD_FILTERS.documents.regex ? 'documents' : 'auto'
  const hosts = form.conditions.find(c => c.field === 'urlHost')?.value || ''
  const [agents, setAgents] = useState<Agent[]>([])
  useEffect(() => {
    if (row.kind === 'agent') void listAgents().then(setAgents)
  }, [row.kind])
  const folder = (target: 'condition' | 'action', path: string) => (
    <Button variant="outline" className="h-auto min-h-10 w-full justify-start gap-2 whitespace-normal text-left" onClick={() => pick(target)}>
      <FolderOpen className="size-4 shrink-0"/><span className="min-w-0 break-words">{path ? folderLabel(path) : 'Choose folder…'}</span>
    </Button>
  )
  const setFilter = (value: DownloadFilter, websites: string) => {
    const next = { ...row, dlKind: value === 'images' || value === 'documents' ? 'image' as const : value }
    const conditions = [form.conditions[0]]
    if (websites) conditions.push({ field: 'urlHost', value: websites })
    conditions.push({ field: 'urlRegex', value: DOWNLOAD_FILTERS[value].regex })
    const description = form.description.replace(/^Download (?:links|YouTube videos|images|documents|pages)(?= filed under|$)/,
      'Download ' + ({ auto: 'links', images: 'images', documents: 'documents', video: 'YouTube videos', page: 'pages' })[value])
    change({ ...form, description, conditions, actions: [next] })
  }
  const attachments = row.kind === 'extractAttachments'
  return (
    <div className="space-y-5 p-1 sm:p-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">{form.id ? 'Edit automation' : 'New automation'}</h2>
        <Button size="sm" variant="ghost" onClick={cancel}><X className="mr-1 size-4"/>Cancel</Button>
      </div>
      <Input aria-label="Automation name" value={form.description} placeholder="Name this automation" onChange={e => change({ ...form, description: e.target.value })}/>
      <div className="space-y-4 rounded-xl border bg-card p-4">
        {attachments ? <Question label="When an email is sent to">
          <Input aria-label="Recipient" placeholder="accounts@example.com" value={source} onChange={e => change({ ...form, conditions: [{ field: 'toExact', value: e.target.value }] })}/>
          <p className="text-xs text-muted-foreground">Save PDF attachments by year and month. Keep the original email.</p>
        </Question> : <Question label={filter ? 'When a link is added or filed under' : 'When an item is added or filed under'}>
          {folder('condition', source)}
          <p className="text-xs text-muted-foreground">Includes subfolders.{filter ? ' Works with both saved links and browser tabs.' : ''}</p>
        </Question>}
        {filter && <div className="grid gap-4 sm:grid-cols-2">
          <Question label="Download">
            <select aria-label="Download" className={select} value={kind} onChange={e => {
              const value = e.target.value as DownloadFilter
              setFilter(value, value === 'video' ? YOUTUBE_HOSTS : kind === 'video' ? '' : hosts)
            }}>
              {Object.entries(DOWNLOAD_FILTERS).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
            </select>
            {(kind === 'images' || kind === 'documents') && <p className="text-xs text-muted-foreground">Matches file extensions in links. Links without an extension are excluded.</p>}
          </Question>
          <Question label="From websites">
            {kind === 'video' ? <div className="text-sm"><p className="flex min-h-10 items-center rounded-md bg-muted px-3">youtube.com · youtu.be</p><p className="mt-2 text-xs text-muted-foreground">Individual videos and Shorts. Channels and playlists are excluded.</p></div>
              : <Input aria-label="From websites" value={hosts.split(' | ').join(', ').split('|').join(',')} placeholder="Any site, or enter domains" onChange={e => setFilter(kind, e.target.value)}/>}
          </Question>
        </div>}
      </div>
      <div className="space-y-4 rounded-xl border bg-card p-4">
        {(filter || attachments || row.kind === 'store') && <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Question label="Save files to">{saveTo}</Question>
            {folders && <Question label="Folder on disk">
              <div className="flex gap-2">
                <Input aria-label="Folder on disk" placeholder="Top level" value={row.storeFolder} onChange={e => set({ storeFolder: e.target.value })}/>
                <Button aria-label="Choose storage folder" variant="outline" onClick={() => pick('storeFolder')}><FolderOpen className="size-4"/></Button>
              </div>
            </Question>}
          </div>
          {folders && !attachments && <Option label="Keep subfolders on disk" checked={row.recursive} onChange={recursive => set({ recursive })}/>}
          {attachments && <p className="text-sm">Example for March 2026 · {[row.a, row.storeFolder, '2026/03/invoice.pdf'].filter(Boolean).join('/')}</p>}
          {row.kind === 'store' && <p className="text-sm text-muted-foreground">The original file stays in place. Only files are copied.</p>}
        </>}
        {filter && <>
          <div className="border-t pt-2">
            <Option label="Keep the original link" checked={!row.deleteSource} onChange={v => set({ deleteSource: !v })}/>
            <Option label="Show downloads in the same Canvas folders as their links" checked={!row.b} onChange={v => v ? set({ b: '' }) : pick('action')}/>
            {row.b && folder('action', row.b)}
          </div>
          <p className="text-sm text-muted-foreground">{row.deleteSource ? 'Canvas removes the link after a successful download.' : 'Canvas connects each link to its saved file.'} {kind === 'video' ? 'Links to the same YouTube video reuse one file per destination.' : 'Repeated filings reuse the saved download at the same destination.'}</p>
          <div className="rounded-lg bg-muted/60 p-3 text-sm [overflow-wrap:anywhere]">
            <p className="font-medium">Example</p>
            <p className="mt-1">A link in {source ? folderLabel(source).replace(/\/$/, '') : 'the chosen folder'}/Favorites saves a file to <strong>{[row.a || 'workspace:home', folders && row.storeFolder, folders && row.recursive && 'Favorites'].filter(Boolean).join('/')}</strong>.</p>
            <p>It appears in {row.b ? folderLabel(row.b) : 'the same Favorites folder in Canvas'}.</p>
          </div>
        </>}
        {row.kind === 'link' && <Question label="Also show the item in">{folder('action', row.a)}<p className="text-xs text-muted-foreground">The original stays in place.</p></Question>}
        {row.kind === 'notify' && <Question label="Send me this notification"><Input aria-label="Message" value={row.a} onChange={e => set({ a: e.target.value })}/></Question>}
        {row.kind === 'agent' && <>
          <Question label="Ask this agent">
            <select aria-label="Agent" className={select} value={row.a} onChange={e => set({ a: e.target.value })}>
              <option value="">Choose agent…</option>{agents.map(a => <option key={a.id} value={a.name}>{a.label || a.name}</option>)}
            </select>
          </Question>
          <Question label="Instructions"><textarea aria-label="Instructions" className="min-h-24 w-full rounded-md border bg-background p-3 text-sm" value={row.b} onChange={e => set({ b: e.target.value })}/></Question>
          <p className="text-xs text-muted-foreground">The agent receives the item ID and title. Canvas notifies you with its response.</p>
        </>}
      </div>
      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 border-t bg-popover py-3">
        <Button variant="ghost" onClick={() => change({ ...form, guide: undefined })}><SlidersHorizontal className="mr-2 size-4"/>Advanced</Button>
        <Button onClick={review} disabled={busy}>Preview<ArrowRight className="ml-2 size-4"/></Button>
      </div>
    </div>
  )
}
