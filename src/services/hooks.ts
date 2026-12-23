import { api } from '@/lib/api'

export interface HookFile {
  path: string
  size: number
  modifiedAt: string
}

function hooksBase(workspaceId: string) {
  return `/workspaces/${workspaceId}/hooks`
}

export async function listHooks(workspaceId: string): Promise<HookFile[]> {
  const res = await api.get<HookFile[]>(hooksBase(workspaceId))
  return res || []
}

export async function getHook(workspaceId: string, path: string): Promise<string> {
  const res = await api.get<{ path: string; content: string }>(`${hooksBase(workspaceId)}/${path}`)
  return res?.content ?? ''
}

export async function saveHook(workspaceId: string, path: string, content: string): Promise<void> {
  await api.put(`${hooksBase(workspaceId)}/${path}`, { content })
}

export async function deleteHook(workspaceId: string, path: string): Promise<void> {
  await api.delete(`${hooksBase(workspaceId)}/${path}`)
}

/** What agent tokens may do with hooks, rules and scripts (workspace `hooks.agentAccess`). */
export type AgentAccess = 'none' | 'read' | 'propose' | 'write'

export const AGENT_ACCESS_HELP: Record<AgentAccess, string> = {
  none: 'Agents cannot see or change automation.',
  read: 'Agents can read rules, hooks, scripts and runs.',
  propose: 'Agents can add rules. They stay disabled until you enable them.',
  write: 'Agents can edit rules, hooks and scripts and run them. Full trust.',
}

export async function getAgentAccess(workspaceId: string): Promise<AgentAccess> {
  const res = await api.get<{ agentAccess: AgentAccess }>(`${hooksBase(workspaceId)}/settings`)
  return res?.agentAccess ?? 'none'
}

export async function setAgentAccess(workspaceId: string, agentAccess: AgentAccess): Promise<AgentAccess> {
  const res = await api.put<{ agentAccess: AgentAccess }>(`${hooksBase(workspaceId)}/settings`, { agentAccess })
  return res?.agentAccess ?? agentAccess
}

// An `example-`, `disabled-` or (legacy) `_` prefix on the filename marks a
// hook as inactive; the engine skips those. Toggling enable/disable is just a
// rename: enabling strips the prefix, disabling prepends `disabled-`.
const DISABLED_PREFIXES = ['example-', 'disabled-', '_']

function splitPath(path: string): { dir: string; base: string } {
  const slash = path.lastIndexOf('/')
  return {
    dir: slash === -1 ? '' : path.slice(0, slash + 1),
    base: slash === -1 ? path : path.slice(slash + 1),
  }
}

function disabledPrefix(base: string): string | null {
  return DISABLED_PREFIXES.find((p) => base.startsWith(p)) ?? null
}

export function isHookEnabled(path: string): boolean {
  return disabledPrefix(splitPath(path).base) === null
}

export function isExampleHook(path: string): boolean {
  return splitPath(path).base.startsWith('example-')
}

export function toggledHookPath(path: string): string {
  const { dir, base } = splitPath(path)
  const prefix = disabledPrefix(base)
  return dir + (prefix ? base.slice(prefix.length) : `disabled-${base}`)
}

export async function setHookEnabled(workspaceId: string, path: string, enabled: boolean): Promise<string> {
  if (isHookEnabled(path) === enabled) return path
  const next = toggledHookPath(path)
  const content = await getHook(workspaceId, path)
  await saveHook(workspaceId, next, content)
  await deleteHook(workspaceId, path)
  return next
}

// Groups hook files by event for display. `{event}.js` and `{event}/*.js` both
// group under `event`; `lib/*.js` groups under `lib`; `rules.json` (with any
// inactive prefix) and `rules/*.json` group under `rules`.
export function groupHooksByEvent(files: HookFile[]): Record<string, HookFile[]> {
  const groups: Record<string, HookFile[]> = {}
  for (const file of files) {
    let group: string
    if (file.path.includes('/')) {
      group = file.path.split('/')[0]
    } else if (/^(?:example-|disabled-|_)?rules\.json$/.test(file.path)) {
      group = 'rules'
    } else {
      group = file.path.replace(/\.js$/, '')
    }
    ;(groups[group] ||= []).push(file)
  }
  return groups
}

// ── Declarative rules (canvas.hook-rules/v1 in git/hooks/rules.json) ────────
// The simple rule-builder UI reads/writes this file; advanced users can edit
// the same JSON directly in the Hooks section.

export interface HookRuleAction {
  action: string
  [key: string]: unknown
}

export interface HookRule {
  id: string
  enabled?: boolean
  description?: string
  /** Opt-in: also fire on events caused by automation (origin ≠ user). */
  cascade?: boolean
  /** Hold the whole then-block (or set on a single action) for human review. */
  approval?: boolean
  /** JSON paths (e.g. 'actions.0.paths') the reviewer may amend before approving. */
  editable?: string[]
  /** Expire undecided proposals after e.g. '24h', '15m' or ms. */
  ttl?: string | number
  /** Set by the server on a rule an agent added; it stays disabled until a user enables it. */
  proposedBy?: { agent: string; at: string }
  /** `event` is one name or an array (any-of). */
  when: { event: string | string[]; [key: string]: unknown }
  then: HookRuleAction[]
}

/**
 * A starting point for the rule form.
 *  - `store`: files that arrive under `path` are copied to a storage backend.
 *  - `download`: what links filed under `path` point at is fetched into
 *    `storeFolder`.
 *  - `document`: a ready rule draft, e.g. built from a document.
 */
export interface RulePrefill {
  kind: 'store' | 'download' | 'document' | 'folder' | 'expenses'
  /** In-memory rule draft; never put message content in a URL. */
  rule?: HookRule
  /** Tree-qualified source folder, e.g. `backends:/workspace/home/foo` or `ctx:/projects/canvas/UI`. */
  path?: string
  /** Folder below the backend root, e.g. `Downloads`. */
  storeFolder?: string
}

/** The shipped folder-skeleton sync hook (started/…backend-tree-sync.js), enabled copy first; null when the workspace has none. */
export function findBackendTreeSyncHook(files: HookFile[]): string | null {
  const candidates = files.filter((f) => f.path.startsWith('started/') && f.path.includes('backend-tree-sync'))
  return candidates.find((f) => isHookEnabled(f.path))?.path ?? candidates[0]?.path ?? null
}

export const RULES_PATH = 'rules.json'

export async function getRules(workspaceId: string): Promise<HookRule[]> {
  try {
    const content = await getHook(workspaceId, RULES_PATH)
    const parsed = JSON.parse(content || '{}')
    return Array.isArray(parsed.rules) ? parsed.rules : []
  } catch {
    return [] // missing or malformed file → start empty
  }
}


// ── Pending actions (approval queue) ────────────────────────────────────────
// Automation held for review: GET /hooks/pending lists proposals, POST
// /hooks/pending/decisions approves (optionally amended) or declines in bulk.

export type PendingActionStatus = 'pending' | 'approved' | 'declined' | 'failed' | 'expired'

export interface PendingActionResult {
  action: string
  status: 'ok' | 'error' | 'skipped'
  error?: string
}

export interface PendingAction {
  actionId: string
  ts: string
  status: PendingActionStatus
  handlerType: 'rule' | 'hook' | 'question'
  handler: string
  event: string | null
  envelope: { event: string | null; payload: Record<string, unknown> }
  when?: Record<string, unknown>
  pathMatch?: { tree: string; path: string; rel: string; prefix?: string } | null
  provenance: { origin: string; causedBy: string | null; depth: number }
  title: string
  summary: string | null
  actions: HookRuleAction[]
  /** JSON paths (rooted at the record, e.g. 'actions.0.paths') the reviewer may amend. */
  editable: string[]
  expiresAt?: string
  decidedAt?: string | null
  decidedBy?: string | null
  amended?: boolean
  result?: PendingActionResult[] | null
}

export interface PendingDecisionOutcome {
  actionId: string
  status: string
  error?: string
  result?: PendingActionResult[] | null
}

export async function listPendingActions(
  workspaceId: string,
  opts: { status?: PendingActionStatus; handler?: string; limit?: number } = {},
): Promise<{ actions: PendingAction[]; total: number }> {
  const params = new URLSearchParams()
  if (opts.status) params.set('status', opts.status)
  if (opts.handler) params.set('handler', opts.handler)
  if (opts.limit) params.set('limit', String(opts.limit))
  const query = params.toString()
  const res = await api.getEnvelope<PendingAction[]>(`${hooksBase(workspaceId)}/pending${query ? `?${query}` : ''}`)
  const actions = res.payload || []
  return { actions, total: res.totalCount ?? actions.length }
}

export async function getPendingAction(workspaceId: string, actionId: string): Promise<PendingAction> {
  const res = await api.get<PendingAction>(`${hooksBase(workspaceId)}/pending/${actionId}`)
  return res
}

export async function decidePendingActions(
  workspaceId: string,
  decisions: {
    approve?: Array<string | { actionId: string; amend?: Record<string, unknown> }>
    decline?: string[]
  },
): Promise<{ decided: number; failed: number; results: PendingDecisionOutcome[] }> {
  const res = await api.post<{ decided: number; failed: number; results: PendingDecisionOutcome[] }>(
    `${hooksBase(workspaceId)}/pending/decisions`, decisions,
  )
  return res
}

/** Progress of a decision applied to every pending action. */
export interface BulkDecision {
  decision: 'approve' | 'decline'
  handler: string | null
  nothingToDo: boolean
  state: 'running' | 'done' | 'failed'
  startedAt: string
  finishedAt?: string
  total: number
  decided: number
  failed: number
  kept: number
  error?: string
}

export async function startBulkDecision(
  workspaceId: string,
  options: { decision: 'approve' | 'decline'; handler?: string; nothingToDo?: boolean },
): Promise<BulkDecision> {
  return api.post<BulkDecision>(`${hooksBase(workspaceId)}/pending/decisions/all`, options)
}

export async function getBulkDecision(workspaceId: string): Promise<BulkDecision | null> {
  return (await api.get<BulkDecision | null>(`${hooksBase(workspaceId)}/pending/decisions/all`)) ?? null
}

// ── Run log + explain (GET /hooks/runs, POST /hooks/explain) ────────────────

export interface HookRunActionResult {
  documentId?: number
  action: string
  status: 'ok' | 'error' | 'skipped'
  error?: string
  /** Where the action put the document: ctx:/a, dir:/a or stored://backend/key. */
  targets?: string[]
}

/** One line of a run's execution trace (see run-log.js createRunTrace). */
export interface HookTraceLine {
  t: number // ms since the run started
  level: 'debug' | 'info' | 'warn' | 'error'
  msg: string
}

export interface HookRun {
  runId: string
  ts: string
  trigger: 'event' | 'backfill' | 'replay' | 'manual' | 'approval'
  event: string
  eventId: string | null
  origin: string
  depth: number
  batch: boolean
  handlerType: 'hook' | 'rule' | 'question' | 'dispatch'
  handler: string
  docIds: number[]
  /** The documents of `docIds` as they are now; one that is gone has its id alone. */
  documents?: { id: number; schema?: string; title?: string }[]
  durationMs: number
  status: 'ok' | 'error' | 'skipped'
  /** Full trace — only on GET /runs/:runId; the list carries traceLines instead. */
  trace?: HookTraceLine[]
  traceLines?: number
  error?: string
  skipReason?: string
  actions?: HookRunActionResult[]
  outputTail?: string
}

/** One run with its execution trace (what the agent was asked/answered, where files landed). */
export async function getRun(workspaceId: string, runId: string): Promise<HookRun> {
  const res = await api.get<HookRun>(`${hooksBase(workspaceId)}/runs/${encodeURIComponent(runId)}`)
  return res
}

export async function listRuns(
  workspaceId: string,
  opts: { limit?: number; handler?: string; event?: string; eventId?: string; documentId?: number; failed?: boolean } = {},
): Promise<HookRun[]> {
  const params = new URLSearchParams()
  if (opts.limit) params.set('limit', String(opts.limit))
  if (opts.handler) params.set('handler', opts.handler)
  if (opts.documentId) params.set('documentId', String(opts.documentId))
  if (opts.event) params.set('event', opts.event)
  if (opts.eventId) params.set('eventId', opts.eventId)
  if (opts.failed) params.set('failed', 'true')
  const query = params.toString()
  const res = await api.get<HookRun[]>(`${hooksBase(workspaceId)}/runs${query ? `?${query}` : ''}`)
  return res || []
}

export interface ExplainCheck {
  key: string
  expected: unknown
  matched: boolean
  unknown?: boolean
}

export interface ExplainResult {
  documentId: number
  event: string
  schema: string
  paths: string[]
  rules: Array<{ id: string; description?: string; cascade: boolean; matched: boolean; enabled: boolean; checks: ExplainCheck[] }>
  hooks: Array<{ path: string; note: string }>
}

export async function explainDocument(
  workspaceId: string,
  body: { documentId: number; event?: string; paths?: string[] },
): Promise<ExplainResult> {
  const res = await api.post<ExplainResult>(`${hooksBase(workspaceId)}/explain`, body)
  return res
}

// ── Backfill + replay + manual run ───────────────────────────────────────────

// Backfill batch size: how many existing documents one backfill/run pass
// feeds to a rule or hook. The hooks panel exposes the knob, persisted per
// browser. Hard server ceiling: BACKFILL_MAX_LIMIT.
export const DEFAULT_BACKFILL_LIMIT = 500
export const BACKFILL_MAX_LIMIT = 10000
const BACKFILL_LIMIT_KEY = 'canvas.hooks.backfillLimit'

export function clampBackfillLimit(value: unknown): number {
  const n = Math.floor(Number(value))
  if (!Number.isFinite(n) || n < 1) return DEFAULT_BACKFILL_LIMIT
  return Math.min(n, BACKFILL_MAX_LIMIT)
}

export function getBackfillLimit(): number {
  try {
    const raw = localStorage.getItem(BACKFILL_LIMIT_KEY)
    return raw ? clampBackfillLimit(raw) : DEFAULT_BACKFILL_LIMIT
  } catch {
    return DEFAULT_BACKFILL_LIMIT
  }
}

export function setBackfillLimit(value: number): number {
  const next = clampBackfillLimit(value)
  try { localStorage.setItem(BACKFILL_LIMIT_KEY, String(next)) } catch { /* private mode */ }
  return next
}

// Event a hook file is bound to by its location: `{event}.js` or `{event}/x.js`.
export function hookEventOf(path: string): string | null {
  if (path.includes('/')) {
    const dir = path.split('/')[0]
    return dir === 'lib' || dir === 'rules' ? null : dir
  }
  if (path.endsWith('.js')) return path.replace(/\.js$/, '').replace(/^(?:example-|disabled-|_)/, '')
  return null
}

export interface BackfillResult {
  target: { ruleId?: string; hookFile?: string }
  event: string
  dryRun: boolean
  processed: number
  total?: number
  nextOffset: number | null
  matched: number
  failed: number
  results: Array<{ docId: number; schema: string; matched?: boolean | null; status?: string; checks?: ExplainCheck[] }>
}

export async function backfillHook(
  workspaceId: string,
  body: { ruleId?: string; hookFile?: string; event?: string; schema?: string; filters?: string[]; ids?: number[]; path?: string; limit?: number; offset?: number; dryRun?: boolean },
): Promise<BackfillResult> {
  const res = await api.post<BackfillResult>(`${hooksBase(workspaceId)}/backfill`, body)
  return res
}

export interface BackfillJob {
  id: string
  ruleIds: string[]
  status: 'running' | 'done' | 'failed' | 'cancelled'
  ruleIndex: number
  processed: number
  total: number | null
  checked: number
  applied: number
  skipped: number
  failed: number
  error: string | null
}

export function startBackfillJob(workspaceId: string, body: { ruleIds: string[]; limit?: number; ids?: number[]; event?: string }): Promise<BackfillJob> {
  return api.post<BackfillJob>(`${hooksBase(workspaceId)}/backfill/jobs`, body)
}

export function getBackfillJob(workspaceId: string, jobId: string): Promise<BackfillJob> {
  return api.get<BackfillJob>(`${hooksBase(workspaceId)}/backfill/jobs/${jobId}`)
}

export function cancelBackfillJob(workspaceId: string, jobId: string): Promise<BackfillJob> {
  return api.delete<BackfillJob>(`${hooksBase(workspaceId)}/backfill/jobs/${jobId}`)
}

export function listBackfillJobs(workspaceId: string): Promise<BackfillJob[]> {
  return api.get<BackfillJob[]>(`${hooksBase(workspaceId)}/backfill/jobs`)
}

export interface HookRunResult {
  target: { hookFile: string }
  event: string
  status: 'ok' | 'error' | 'skipped' | 'held'
  error?: string
  durationMs?: number
  runId?: string
}

// Run one JS hook by hand with a synthesized, document-less envelope
// ({ workspaceId, manual: true, origin: 'manual' }). For structural hooks
// (folder sync, housekeeping); document-shaped hooks go through backfillHook.
export async function runHook(
  workspaceId: string,
  body: { hookFile: string; event?: string; payload?: Record<string, unknown> },
): Promise<HookRunResult> {
  const res = await api.post<HookRunResult>(`${hooksBase(workspaceId)}/run`, body)
  return res
}

export async function replayRun(workspaceId: string, runId: string): Promise<{ status: string }> {
  const res = await api.post<{ status: string }>(`${hooksBase(workspaceId)}/runs/${runId}/replay`, {})
  return res
}

// ── Create-hook wizard backend (GET /hooks/meta + POST /hooks/generate) ─────

export interface HookEventMeta {
  name: string
  document: boolean
  description: string
  payload: string
}

export interface HookActionMeta {
  id: string
  label: string
  description: string
}

export interface HookContextApiEntry {
  name: string
  signature: string
  description: string
}

export interface HooksMeta {
  events: HookEventMeta[]
  actions: HookActionMeta[]
  classifier: { predicates: string[]; fields: string[] }
  contextApi: HookContextApiEntry[]
  /** Schemas actually present in this workspace (live document counts). */
  schemas?: Array<{ id: string; name: string; count: number }>
}

export async function getHooksMeta(workspaceId: string): Promise<HooksMeta> {
  const res = await api.get<HooksMeta>(`${hooksBase(workspaceId)}/meta`)
  return res
}

// Generates an editable, disabled-by-default skeleton on the server and
// returns its path; the caller opens it in the editor.
export async function generateHook(
  workspaceId: string,
  spec: { event: string; name: string; actions: string[] },
): Promise<{ path: string; content: string }> {
  const res = await api.post<{ path: string; content: string }>(
    `${hooksBase(workspaceId)}/generate`, spec,
  )
  return res
}

/**
 * Read the rules file, change the list and save it. A workspace without the
 * file has no rules yet. A file that cannot be read or parsed is never
 * replaced: the change fails instead.
 */
export async function updateHookRules(workspaceId: string, change: (rules: HookRule[]) => HookRule[]): Promise<HookRule[]> {
  let parsed: unknown = { $schema: 'canvas.hook-rules/v1', rules: [] }
  try {
    const res = await api.get<{ content: string }>(`${hooksBase(workspaceId)}/${RULES_PATH}`, { quiet: true })
    parsed = JSON.parse(res?.content ?? '')
  } catch (error) {
    if ((error as { statusCode?: number } | null)?.statusCode !== 404) {
      throw new Error(error instanceof SyntaxError ? 'The workspace rules file is not valid JSON. Fix it under Developer tools first.' : error instanceof Error ? error.message : 'Could not read the workspace rules')
    }
  }
  const rules = Array.isArray(parsed) ? parsed : (parsed as { rules?: unknown } | null)?.rules
  if (!Array.isArray(rules)) throw new Error('The workspace rules file has no list of rules. Fix it under Developer tools first.')
  const next = change(rules as HookRule[])
  if (next !== rules) await saveHook(workspaceId, RULES_PATH, JSON.stringify(Array.isArray(parsed) ? next : { ...(parsed as object), rules: next }, null, 2) + '\n')
  return next
}

/** Add rules to the workspace; one whose id is already there is left as it is. */
export async function appendHookRules(workspaceId: string, rule: HookRule | HookRule[]): Promise<void> {
  await updateHookRules(workspaceId, (rules) => {
    const additions = [rule].flat().filter(item => !rules.some(existing => existing.id === item.id))
    return additions.length ? [...rules, ...additions] : rules
  })
}

/** One line of the workspace transaction log (canvas-server docs/transaction-log.md). */
export interface Transaction {
  ts: string
  /** insert, update, move, link, unlink, delete, or a tree event name (tree.path.inserted, …). */
  op: string
  id?: number
  schema?: string
  title?: string
  /** Tree-qualified: ctx:/projects/x, dir:/Archive, backends:/imap/account/INBOX. */
  paths?: string[]
  /** user:<email>, user:owner, agent:<name>, share-token, rule, hook, backfill, replay or system. */
  by: string
  via?: string
  origin?: string
  /** The rule id or hook file whose run made the write. */
  handler?: string
  causedBy?: string
  from?: string
  url?: string
  mime?: string
  features?: string[]
  /** A moved tree path (one string each) or a moved file (storage URLs; `from` is empty for a first copy). */
  moved?: { from: string | string[]; to: string | string[] }
  recursive?: boolean
  silent?: boolean
}

export interface TransactionFilter {
  op?: string
  schema?: string
  by?: string
  handler?: string
  path?: string
  documentId?: number
  q?: string
  /** ISO times: entries at or after `since`, before `until`. */
  since?: string
  until?: string
  before?: string
  limit?: number
}

export async function listTransactions(
  workspaceId: string,
  filter: TransactionFilter = {},
): Promise<{ entries: Transaction[]; nextBefore: string | null }> {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(filter)) {
    if (value !== undefined && value !== '') params.set(key, String(value))
  }
  const query = params.toString()
  const res = await api.get<{ entries: Transaction[]; nextBefore?: string | null }>(`/workspaces/${workspaceId}/transactions${query ? `?${query}` : ''}`)
  return { entries: res?.entries || [], nextBefore: res?.nextBefore ?? null }
}

export interface RulePreview {
  issues: { message: string; blocking: boolean }[]
  futureOnly?: boolean
  event?: string
  processed: number
  total?: number
  nextOffset: number | null
  results: { docId: number; title: string; folders: string[]; videoId?: string | null }[]
}

export function previewRule(workspace: string, rule: HookRule, limit: number, offset: number, signal?: AbortSignal) {
  return api.post<RulePreview>(hooksBase(workspace) + '/preview', { rule, limit, offset }, { signal, quiet: true })
}
