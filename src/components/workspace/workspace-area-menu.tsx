import { useCreateCanvas } from '@/hooks/useCreateCanvas'
import { InsertMenu } from '@/components/common/insert-menu'
import { useState, type ReactNode } from 'react'
import { ContextMenuShell } from '@/components/common/context-menu-shell'
import { useToast } from '@/components/ui/use-toast'
import { useTreeOperations } from '@/hooks/useTreeOperations'

/** Shared actions for the current folder, including empty menu and header space. */
export function WorkspaceAreaMenu({ workspaceId, treeName = 'directory', path = '/', children, className, headerOnly = false, addressUrl, readOnly = false }: {
  workspaceId: string; treeName?: string; path?: string; children: ReactNode; className?: string; headerOnly?: boolean; addressUrl?: string; readOnly?: boolean
}) {
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null)
  const { showToast } = useToast()
  const createCanvas = useCreateCanvas()
  const ops = useTreeOperations({ workspaceId, treeName })
  const actions = [
    ...(headerOnly ? [{ label: 'Copy URL', run: async () => {
      const url = new URL(addressUrl ?? window.location.href, window.location.origin)
      await navigator.clipboard.writeText(url.href)
      showToast({ title: 'URL copied' })
    } }] : []),
    ...(!readOnly && ops.onImportDocuments ? [{ label: 'Import documents…', run: () => ops.onImportDocuments!(path) }] : []),
    { label: 'Export documents…', run: () => ops.onExportDocuments!(path) },
  ]
  return <div className={className} onContextMenu={event => {
    if (event.defaultPrevented || (event.target as Element).closest('input, textarea, [contenteditable=true]') || (headerOnly && !(event.target as HTMLElement).closest('.canvas-navigation'))) return
    event.preventDefault()
    setAnchor({ x: event.clientX, y: event.clientY })
  }}>
    {children}
    {anchor && <ContextMenuShell {...anchor} onClose={() => setAnchor(null)} className="min-w-44 rounded-md border bg-popover p-1 shadow-elevation-3">
      {!readOnly && treeName !== 'backends' && <InsertMenu variant="context" include={['folder']}
        onCanvas={() => { setAnchor(null); createCanvas(workspaceId, path, treeName) }}
        onSelect={() => {
          setAnchor(null)
          const name = prompt('New folder name:')?.trim()
          if (!name) return
          if (/[\\/]/.test(name) || name === '.' || name === '..') return alert('Enter a folder name without slashes')
          void ops.onInsertPath(`${path === '/' ? '' : path}/${name}`).catch(error => alert(String(error)))
        }} />}
      {actions.map(action => <button key={action.label} type="button" className="block w-full rounded-sm px-3 py-1.5 text-left text-xs hover:bg-accent" onClick={() => {
        setAnchor(null)
        void action.run().catch(error => alert(error instanceof Error ? error.message : String(error)))
      }}>{action.label}</button>)}
    </ContextMenuShell>}
  </div>
}
