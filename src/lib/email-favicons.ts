import { useSyncExternalStore } from 'react'

const key = 'canvas:emailFavicons'
function read() {
  try { return localStorage.getItem(key) === 'on' } catch { return false }
}

let enabled = read()
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function setEmailFavicons(value: boolean) {
  try { localStorage.setItem(key, value ? 'on' : 'off') } catch { /* session only */ }
  enabled = value
  for (const listener of listeners) listener()
}

export function useEmailFavicons() {
  return useSyncExternalStore(subscribe, () => enabled, () => false)
}
