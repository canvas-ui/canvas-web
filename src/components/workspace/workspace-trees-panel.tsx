import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { createWorkspaceTree, listWorkspaceTrees, type WorkspaceTreeSummary } from '@/services/workspace'
import { buildWorkspaceUrl } from '@/utils/url-params'

export function WorkspaceTreesPanel({ workspaceName }: { workspaceName: string }) {
  const [trees, setTrees] = useState<WorkspaceTreeSummary[]>([])
  const [name, setName] = useState('')
  const [kind, setKind] = useState('directory')
  const [path, setPath] = useState('/')
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    listWorkspaceTrees(workspaceName).then(rows => {
      if (!cancelled) setTrees(rows)
    }).catch(err => { if (!cancelled) setError(err.message) })
    return () => { cancelled = true }
  }, [open, workspaceName])

  return (
    <details className="rounded-lg border p-4" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-semibold">Additional trees</summary>
      <p className="mt-2 text-xs text-muted-foreground">Organize the same files in more than one way without copying their contents.</p>
      <ul className="my-3 divide-y">
        {trees.filter(tree => tree.name !== 'backends').map(tree => (
          <li key={tree.id} className="flex items-center justify-between gap-2 py-2 text-sm">
            <Link className="truncate underline underline-offset-4" to={buildWorkspaceUrl(workspaceName, '/', tree.name)}>{tree.name}</Link>
            <span className="text-xs text-muted-foreground">{tree.type === 'directory' ? 'Directory' : 'Context'}</span>
          </li>
        ))}
      </ul>
      <form className="space-y-3" onSubmit={async event => {
        event.preventDefault()
        if (!name.trim() || creating) return
        setCreating(true)
        setError('')
        try {
          const created = await createWorkspaceTree(workspaceName, {
            name: name.trim(), type: kind === 'directory' ? 'directory' : 'context',
            ...(kind === 'projection' ? { projectFrom: path.trim() } : {}),
          })
          setTrees(rows => [...rows.filter(row => row.id !== created.id), created])
          setName('')
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Could not create the tree')
        } finally {
          setCreating(false)
        }
      }}>
        <label className="block text-xs font-medium">Tree name
          <Input className="mt-1" required value={name} onChange={event => setName(event.target.value)} placeholder="Family photos" />
        </label>
        <label className="block text-xs font-medium">Start with
          <select className="mt-1 block w-full rounded-md border bg-background p-2 text-sm" value={kind} onChange={event => setKind(event.target.value)}>
            <option value="directory">Empty directory tree</option>
            <option value="context">Empty context tree</option>
            <option value="projection">Context tree from existing folders</option>
          </select>
        </label>
        {kind === 'projection' && (
          <label className="block text-xs font-medium">Folder in the directory tree
            <Input required className="mt-1" pattern="/.*" value={path} onChange={event => setPath(event.target.value)} placeholder="/Pictures/Family" />
            <span className="mt-1 block font-normal text-muted-foreground">Use / for all folders. This links the files once. Later folder changes stay separate. Folders with the same name share a context.</span>
          </label>
        )}
        <Button size="sm" type="submit" disabled={creating || !name.trim()}>{creating ? 'Creating…' : 'Create tree'}</Button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </form>
    </details>
  )
}
