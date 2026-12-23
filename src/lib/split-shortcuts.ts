import { useSyncExternalStore } from 'react'

export const splitActions = { view: 'View', edit: 'Edit', link: 'Link', move: 'Move' } as const
export type SplitAction = keyof typeof splitActions
export const splitKeys = Array.from({ length: 12 }, (_, i) => 'F' + (i + 1))
const splitDefaults = { view: 'F2', edit: 'F3', link: 'F5', move: 'F6' }
export const splitOrder = Object.keys(splitActions) as SplitAction[]
const storageKey = 'canvas:split-shortcuts'

function read() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || 'null')
    if (!saved) return splitDefaults
    const keys = splitOrder.map(action => saved[action]).filter(key => key !== '')
    if (keys.every(key => splitKeys.includes(key)) && keys.length === new Set(keys).size) return saved as typeof splitDefaults
  } catch { /* use defaults */ }
  return splitDefaults
}

let current = read()
const listeners = new Set<() => void>()
function sync(event: StorageEvent) {
  if (event.key && event.key !== storageKey) return
  current = read()
  for (const fn of listeners) fn()
}

function subscribe(fn: () => void) {
  if (!listeners.size) window.addEventListener('storage', sync)
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
    if (!listeners.size) window.removeEventListener('storage', sync)
  }
}

export function useSplitKeys() {
  return useSyncExternalStore(subscribe, () => current, () => splitDefaults)
}

export function setSplitKey(action?: SplitAction, key = '') {
  if (key && !splitKeys.includes(key)) return
  const next = action ? { ...current, [action]: key } : splitDefaults
  const conflict = key && splitOrder.find(other => current[other] === key)
  if (action && conflict) next[conflict] = current[action]
  current = next
  try { localStorage.setItem(storageKey, JSON.stringify(current)) } catch { /* keep in memory */ }
  for (const fn of listeners) fn()
}

export function matchSplitKey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  return splitOrder.find(action => current[action] && current[action] === event.key)
}

export interface SplitControls {
  direction: 'left' | 'right'
  destination: string
  canLink: boolean
  canMove: boolean
  transfer: (ids: number[], move: boolean) => Promise<boolean>
}

export function splitPermissions(source: { treeName: string; path: string }, target: { treeName: string; path: string }) {
  const canLink = target.treeName !== 'backends' && (source.treeName !== target.treeName || source.path !== target.path)
  return { canLink, canMove: canLink && source.treeName !== 'backends' }
}
