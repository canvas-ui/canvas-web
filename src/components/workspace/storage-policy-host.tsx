import { useSyncExternalStore } from 'react'
import { StoragePolicyPanel } from '@/components/menu/shared/StoragePolicyPanel'
import { invalidateStoragePolicies } from '@/hooks/useStoragePolicies'
import { currentStoragePolicyRequest, setStoragePolicyRequest, subscribeStoragePolicyRequest } from '@/lib/storage-policy-editor'

/** Shows the storage-policy editor that `openStoragePolicyEditor` asked for. */
export function StoragePolicyHost() {
  const current = useSyncExternalStore(subscribeStoragePolicyRequest, currentStoragePolicyRequest)
  if (!current) return null
  return (
    <StoragePolicyPanel
      key={`${current.workspaceId}|${current.path}|${current.policy?.id ?? ''}|${current.initial?.kind ?? ''}|${current.initial?.backend ?? ''}`}
      workspaceId={current.workspaceId} path={current.path} policy={current.policy} initial={current.initial}
      onClose={() => setStoragePolicyRequest(null)}
      onSaved={() => invalidateStoragePolicies(current.workspaceId)}
    />
  )
}
