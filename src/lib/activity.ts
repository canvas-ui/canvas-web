import type { HookRule, HookRuleAction, HookRun, HookRunActionResult, Transaction } from '../services/hooks'
import { describeEnd, endOfSelector } from './placement.ts'

// Plain-language reading of the two automation logs: hook runs (what a rule or
// hook did with a document) and the transaction log (every write, by anyone).

/** A tree path or storage URL the way a person names the place. */
export function describePlace(target: string): string {
  const stored = /^stored:\/\/([^/]+)\/(.*)$/.exec(target)
  if (stored) return `${stored[1]}/${decodeSafe(stored[2])}`
  return describeEnd(endOfSelector(target))
}

function decodeSafe(value: string): string {
  try { return decodeURIComponent(value) } catch { return value }
}

const list = (values: string[]) => values.map(describePlace).join(', ')

const DONE: Record<string, (action: HookRuleAction | undefined, result: HookRunActionResult) => string> = {
  link: (action, result) => `Filed into ${list(result.targets ?? pathsOf(action))}`,
  unlink: (action, result) => `Removed from ${list(result.targets ?? pathsOf(action))}`,
  store: (action, result) => result.targets?.length
    ? `${action?.mode === 'move' ? 'Moved' : 'Copied'} to ${list(result.targets)}`
    : `${action?.mode === 'move' ? 'Moved' : 'Copied'} to ${String(action?.to ?? 'a backend')}`,
  unstore: (action) => `Copy removed from ${[action?.from ?? 'a backend'].flat().join(', ')}`,
  tag: (action) => `Tagged ${[action?.tags ?? []].flat().join(', ') || 'it'}`,
  download: (_, result) => result.targets?.length ? 'Downloaded to ' + list(result.targets) : 'Downloaded linked content',
  extractAttachments: () => 'Attachments saved',
  sendFile: () => 'Sent on',
  moveMessage: (action) => `Moved in the mailbox${typeof action?.folder === 'string' ? ` to ${action.folder}` : ''}`,
  notify: () => 'Notification sent',
  agent: (action) => `Handed to agent ${String(action?.slug ?? '')}`.trim(),
  script: (action) => `Ran script ${String(action?.script ?? action?.name ?? '')}`.trim(),
  delete: () => 'Moved to Trash',
  destroy: () => 'Deleted for good',
}

const ATTEMPT: Record<string, string> = {
  link: 'File it', unlink: 'Remove it from a folder', store: 'Store it on a backend', unstore: 'Remove a stored copy', tag: 'Tag it',
  download: 'Download', extractAttachments: 'Save attachments', sendFile: 'Send it on', moveMessage: 'Move it in the mailbox',
  notify: 'Notify', agent: 'Ask the agent', script: 'Run the script', delete: 'Move it to Trash', destroy: 'Delete it',
}

function pathsOf(action: HookRuleAction | undefined): string[] {
  const paths = action?.paths
  return Array.isArray(paths) ? paths.map(String) : typeof paths === 'string' ? [paths] : []
}

/** One action of a rule run as a sentence. `action` is the rule's own step, when the rule still has it. */
export function describeRunAction(result: HookRunActionResult, action?: HookRuleAction): string {
  if (result.status === 'ok') return DONE[result.action]?.(action, result) ?? result.action
  if (result.action === 'download' && result.status === 'skipped' && result.documentId) return 'Reused the saved file and updated its folders and links'
  if (result.action === 'download' && /\[youtube\].*sign in to confirm you(?:['’]re| are) not a bot/i.test(result.error || '')) {
    return 'YouTube asked the workspace server to sign in. The link was kept. Canvas downloads anonymously, so signing in here won’t change this run. Try one video again later.'
  }
  if (result.action === 'download' && /(?:yt-dlp|wget).*?(?:ENOENT|No such file or directory)/i.test(result.error || '')) {
    return 'Download unavailable. Ask an administrator to install ' + (/yt-dlp/i.test(result.error || '') ? 'yt-dlp' : 'wget') + ' on the workspace host, then retry.'
  }
  const attempt = ATTEMPT[result.action] ?? result.action
  return `${attempt}: ${result.status === 'error' ? 'failed' : 'skipped'}${result.error ? `, ${result.error}` : ''}`
}

interface RunSummary {
  /** The rule's name, or the hook file. */
  handler: string
  /** One sentence per action; for a hook, a single line. */
  steps: { text: string; status: 'ok' | 'error' | 'skipped' }[]
  status: 'ok' | 'error' | 'skipped'
}

const SKIP_REASONS: Record<string, string> = {
  cascade: 'Skipped: the change was made by automation, and this one only reacts to people',
  depth: 'Skipped: too many automated steps in a row',
}

/** What one run did, in words. `rules` are the workspace's current rules, by id. */
export function summarizeRun(run: HookRun, rules: Map<string, HookRule>): RunSummary {
  const rule = run.handlerType === 'rule' ? rules.get(run.handler) : undefined
  const handler = run.handlerType === 'rule' ? rule?.description || run.handler : run.handler
  if (run.actions?.length) {
    return { handler, status: run.status, steps: run.actions.map((result, index) => ({ text: describeRunAction(result, rule?.then?.[index]?.action === result.action ? rule.then[index] : undefined), status: result.status })) }
  }
  const text = run.status === 'error' ? `Failed: ${run.error || 'no error message'}`
    : run.status === 'skipped' ? SKIP_REASONS[run.skipReason ?? ''] ?? `Skipped${run.skipReason ? `: ${run.skipReason}` : ''}`
      : run.handlerType === 'hook' ? 'Ran' : 'Nothing to do'
  return { handler, status: run.status, steps: [{ text, status: run.status }] }
}

const TRIGGERS: Record<string, string> = {
  backfill: 'applied to existing documents', replay: 'replayed by hand', manual: 'run by hand', approval: 'after approval',
}

/** Why a run happened, when it was not simply a new event. */
export function describeTrigger(run: HookRun): string | null {
  return TRIGGERS[run.trigger] ?? null
}

const TREE_OPS: Record<string, string> = {
  'tree.created': 'Tree created', 'tree.renamed': 'Tree renamed', 'tree.deleted': 'Tree deleted',
  'tree.path.inserted': 'Folder created', 'tree.path.moved': 'Folder moved', 'tree.path.copied': 'Folder copied', 'tree.path.removed': 'Folder removed',
  'tree.layer.merged': 'Folder merged', 'tree.layer.subtracted': 'Folder subtracted',
}

/** What a transaction log entry says happened, and where. */
export function describeTransaction(entry: Transaction): { what: string; where: string } {
  const paths = list(entry.paths ?? [])
  const from = list([entry.moved?.from ?? []].flat().filter(Boolean))
  const to = list([entry.moved?.to ?? []].flat().filter(Boolean))
  if (entry.op.startsWith('tree.')) {
    const what = TREE_OPS[entry.op] ?? entry.op
    return entry.moved ? { what, where: `${from} → ${to}` } : { what, where: paths || entry.title || '' }
  }
  if (entry.moved) return from ? { what: 'Moved', where: `${from} → ${to}` } : { what: 'Stored', where: to }
  const tags = (entry.features ?? []).join(', ')
  switch (entry.op) {
    case 'insert': return { what: 'Added', where: paths }
    case 'update': return { what: 'Changed', where: paths }
    case 'link': return tags ? { what: `Tagged ${tags}`, where: paths } : { what: 'Filed', where: paths }
    case 'unlink': return tags && !paths ? { what: `Untagged ${tags}`, where: '' } : { what: 'Removed from', where: paths }
    case 'delete': return { what: 'Deleted', where: paths }
    default: return { what: entry.op, where: paths }
  }
}

const ORIGINS: Record<string, string> = {
  rule: 'A rule', hook: 'A hook', backfill: 'Apply to existing', replay: 'Replay', system: 'Sync', approval: 'An approved action', manual: 'A manual run',
}

/** Who made a write. A rule is named by its description when the workspace still has it. */
export function describeActor(entry: Transaction, rules: Map<string, HookRule>): string {
  if (entry.handler) {
    const rule = rules.get(entry.handler)
    return rule ? `Rule “${rule.description || rule.id}”` : /\.[cm]?js$/.test(entry.handler) ? `Hook ${entry.handler}` : `Rule ${entry.handler}`
  }
  if (entry.by === 'user:owner') return 'Owner'
  if (entry.by.startsWith('user:')) return entry.by.slice(5)
  if (entry.by.startsWith('agent:')) return `Agent ${entry.by.slice(6)}`
  if (entry.by === 'share-token') return 'A share link'
  return ORIGINS[entry.by] ?? entry.by
}

export interface RunStat { count: number; errors: number; last: HookRun }

/** Runs per rule or hook file: how often it ran, how often it failed, and its latest run. */
export function aggregateRuns(runs: HookRun[]): Record<string, RunStat> {
  const out: Record<string, RunStat> = {}
  for (const run of runs) {
    if (run.status === 'skipped') continue
    const stat = (out[run.handler] ||= { count: 0, errors: 0, last: run })
    stat.count++
    if (run.status === 'error') stat.errors++
    if (run.ts > stat.last.ts) stat.last = run
  }
  return out
}

/** `3 min ago`, `5 h ago`, then the date. */
export function relativeTime(iso: string, now = Date.now()): string {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60000)
  if (!Number.isFinite(minutes) || minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `${hours} h ago`
  return `${Math.floor(hours / 24)} d ago`
}
