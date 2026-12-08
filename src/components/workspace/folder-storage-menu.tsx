import { useCallback, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Cloud, FolderSync, HardDrive, Settings2, Upload } from 'lucide-react'
import { MenuItem, MenuNote, MenuSeparator, SubMenu } from '@/components/common/context-menu'
import { openStoragePolicyEditor } from '@/lib/storage-policy-editor'
import { useStoragePolicies } from '@/hooks/useStoragePolicies'
import { backendTitle } from '@/lib/backend-upload'
import { placementLink } from '@/lib/automation-links'
import { listBackends, type Backend } from '@/services/workspace'
import {
  listStoragePolicies, policiesForPath, policyTargetBackends, qualifyPolicyPath,
  type StoragePoliciesResponse, type StoragePolicy, type StoragePolicyTree,
} from '@/services/storage-policies'

const backendIcon = (backend: Backend) => (['s3', 'gdrive'].includes(backend.driver)
  ? <Cloud className="h-3 w-3 shrink-0" /> : <HardDrive className="h-3 w-3 shrink-0" />)

/**
 * "Mirror to ▸" and "Copy to ▸" for a folder of a context or directory tree:
 * one row per backend that can take the folder. A backend that already holds
 * it is checked and opens that placement; another opens the editor with the
 * backend chosen, where the folder on the backend can be changed before saving.
 */
export function FolderStorageMenu({ workspaceId, tree, path, onClose }: {
  workspaceId: string
  tree: StoragePolicyTree
  path: string
  onClose: () => void
}) {
  const navigate = useNavigate()
  const qualified = qualifyPolicyPath(tree, path)
  const { policies } = useStoragePolicies(workspaceId)
  const [backends, setBackends] = useState<Backend[] | null>(null)
  const [capabilities, setCapabilities] = useState<StoragePoliciesResponse['capabilities']>({})
  const [error, setError] = useState('')
  // Loaded when a submenu first opens: most menus are closed without it.
  const load = useCallback(() => {
    if (backends) return
    Promise.all([listBackends(workspaceId), listStoragePolicies(workspaceId)])
      .then(([list, current]) => { setBackends(list); setCapabilities(current.capabilities) })
      .catch(err => { setBackends([]); setError(err instanceof Error ? err.message : 'Could not load the backends') })
  }, [backends, workspaceId])

  const here = useMemo(() => policies.filter(policy => policy.enabled && policy.path === qualified), [policies, qualified])
  // Placements of a folder above that reach this one.
  const inherited = useMemo(() => policiesForPath(policies, tree, path).filter(policy => policy.path !== qualified), [policies, tree, path, qualified])

  const open = (kind: 'mirror' | 'filing', backend: Backend, existing?: StoragePolicy) => {
    onClose()
    openStoragePolicyEditor(existing ? { workspaceId, path: qualified, policy: existing } : { workspaceId, path: qualified, initial: { kind, backend: backend.address } })
  }

  const rows = (kind: 'mirror' | 'filing') => {
    if (!backends) return <MenuNote>Loading…</MenuNote>
    if (error) return <MenuNote>{error}</MenuNote>
    const candidates = policyTargetBackends(backends, capabilities, kind)
    const ofKind = (policy: StoragePolicy) => (policy.kind ?? 'mirror') === kind
    return (
      <>
        {candidates.length === 0 && (
          <MenuNote>{kind === 'mirror'
            ? 'No connected backend can be a mirror: it has to keep folders and a trash. Add a folder, an S3 bucket or Google Drive in Files & storage.'
            : 'No connected backend can take copies. Add one in Files & storage.'}</MenuNote>
        )}
        {candidates.map(backend => {
          const existing = here.find(policy => ofKind(policy) && policy.targets.some(target => target.backend === backend.address))
          const target = existing?.targets.find(t => t.backend === backend.address)
          return (
            <MenuItem
              key={backend.address} icon={backendIcon(backend)} label={backendTitle(backend)} checked={!!existing}
              hint={existing ? `/${target?.folder ?? ''}` : undefined}
              onSelect={() => open(kind, backend, existing)}
            />
          )
        })}
        {inherited.filter(ofKind).map(policy => (
          <MenuNote key={policy.id}>
            Already {kind === 'mirror' ? 'mirrored' : 'copied'} through {policy.path.replace(/^(ctx|dir):/, '')} to {policy.targets.map(t => t.backend).join(', ')}.
          </MenuNote>
        ))}
        <MenuSeparator />
        <MenuItem
          icon={<Settings2 className="h-3 w-3 shrink-0" />} label="All placements…"
          onSelect={() => { onClose(); navigate(placementLink(workspaceId, qualified, 'backend')) }}
        />
      </>
    )
  }

  const mirrored = here.some(policy => (policy.kind ?? 'mirror') === 'mirror')
  return (
    <>
      <SubMenu
        id="mirror" icon={<FolderSync className={mirrored ? 'h-3 w-3 shrink-0 text-primary' : 'h-3 w-3 shrink-0'} />}
        label="Mirror to" onOpen={load}
      >
        <MenuNote>The backend follows this folder and its subfolders, and changes made on the backend come back.</MenuNote>
        {rows('mirror')}
      </SubMenu>
      <SubMenu id="copy" icon={<Upload className="h-3 w-3 shrink-0" />} label="Copy to" onOpen={load}>
        <MenuNote>What is filed here is also copied to the backend. Nothing comes back, and nothing is removed there.</MenuNote>
        {rows('filing')}
      </SubMenu>
    </>
  )
}
