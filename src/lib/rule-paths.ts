import type { HookRule } from '../services/hooks'

/** The events a rule reacts to, as a list. */
export function ruleEvents(rule: HookRule): string[] {
  const e = rule.when?.event
  return Array.isArray(e) ? e.map(String) : e ? [String(e)] : []
}

/** The folders a rule is bound to (empty when it has no path condition). */
export function rulePaths(rule: HookRule): string[] {
  const p = rule.when?.eventPathExact ?? rule.when?.pathExact ?? rule.when?.path
  return Array.isArray(p) ? p.map(String) : typeof p === 'string' ? [p] : []
}

// A backends-tree path is /<anchor>/<address>/<rel>: workspace:home mounts at
// /workspace/home, a device mount at /device/<device>/<mount>. Splitting it
// gives the backend address and the folder below the mount.
interface BackendsPathParts { backend: string; rel: string }

export function splitBackendsPath(path: string): BackendsPathParts | null {
  const parts = String(path || '').split('/').filter(Boolean)
  if (parts[0] === 'workspace' && parts.length >= 2) return { backend: `workspace:${parts[1]}`, rel: parts.slice(2).join('/') }
  if (parts[0] === 'device') return parts.length >= 3 ? { backend: parts[2], rel: parts.slice(3).join('/') } : null
  return parts.length >= 2 ? { backend: parts[1], rel: parts.slice(2).join('/') } : null
}
