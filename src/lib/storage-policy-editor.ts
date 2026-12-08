import type { StoragePolicy } from '@/services/storage-policies'

// The storage-policy editor is opened from wherever a folder is at hand (tree
// menus, folder tiles). One host in the app shell shows it
// (components/workspace/storage-policy-host), so a menu can ask for it and close.
export interface StoragePolicyRequest {
  workspaceId: string
  // Qualified tree folder: "dir:/Invoices" or "ctx:/Work".
  path: string
  // An existing policy to edit; without it a new one is set up.
  policy?: StoragePolicy
  // What a new policy starts with.
  initial?: { kind?: 'mirror' | 'filing'; backend?: string }
}

let request: StoragePolicyRequest | null = null
const listeners = new Set<() => void>()

export function setStoragePolicyRequest(next: StoragePolicyRequest | null): void {
  request = next
  for (const listener of listeners) listener()
}
export const openStoragePolicyEditor = (next: StoragePolicyRequest): void => setStoragePolicyRequest(next)
export const currentStoragePolicyRequest = (): StoragePolicyRequest | null => request
export function subscribeStoragePolicyRequest(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
