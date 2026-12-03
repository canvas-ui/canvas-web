import type { HookRule, HookRuleAction } from '../services/hooks'
import type { StoragePolicy } from '../services/storage-policies'
import { rulePaths, splitBackendsPath } from './rule-paths.ts'

// A placement says where what arrives in one folder also goes. Either end is
// a folder of a virtual tree (context, directory) or a folder on a storage
// backend, which gives four kinds. Two engines carry them out: storage
// policies (tree folder to backend folders) and rules that only file or store.

export type PlaceSpace = 'virtual' | 'backend'

export interface PlaceEnd {
  space: PlaceSpace
  /** The tree name of a virtual end, the backend address of a backend end. */
  where: string
  /** Folder inside `where`, with a leading slash; `/` is its root. */
  path: string
}

export type PlacementKind = 'backend-virtual' | 'virtual-backend' | 'virtual-virtual' | 'backend-backend'

export const PLACEMENT_KINDS: { kind: PlacementKind; title: string; blurb: string }[] = [
  { kind: 'backend-virtual', title: 'Backend to tree', blurb: 'What arrives in a backend folder is filed into a tree folder. The file stays where it is.' },
  { kind: 'virtual-backend', title: 'Tree to backend', blurb: 'What is filed into a tree folder is stored in a backend folder.' },
  { kind: 'virtual-virtual', title: 'Tree to tree', blurb: 'What is filed into a tree folder is filed into another one as well. A directory folder can bring its sub-folders.' },
  { kind: 'backend-backend', title: 'Backend to backend', blurb: 'What arrives in a backend folder is copied to another backend.' },
]

/** How the destination follows the source. */
export type PlacementVerb = 'mirror' | 'copy' | 'move' | 'link'

export const VERB_LABELS: Record<PlacementVerb, { label: string; hint: string }> = {
  mirror: { label: 'Mirror', hint: 'Kept in step. Filing stores a copy, unfiling moves that copy to the backend’s Trash.' },
  copy: { label: 'Copy', hint: 'A copy is stored. It stays when the document is unfiled.' },
  move: { label: 'Move', hint: 'The file is moved off its source backend once the destination has it.' },
  link: { label: 'File', hint: 'Filed, not copied. The file stays where it is.' },
}

export interface Placement {
  /** `policy:<id>` or `rule:<id>`. */
  key: string
  engine: 'policy' | 'rule'
  kind: PlacementKind
  verb: PlacementVerb
  name: string
  from: PlaceEnd[]
  to: PlaceEnd[]
  details: string[]
  enabled: boolean
  policy?: StoragePolicy
  rule?: HookRule
}

const slashed = (path: string) => `/${String(path || '').split('/').filter(Boolean).join('/')}`

/** `dir:/a`, `/a` (a directory folder too), `ctx:/a` or `backends:/workspace/home/a` as an end. */
export function endOfSelector(selector: string): PlaceEnd {
  const match = /^([a-z][\w-]*):(\/.*)?$/i.exec(selector)
  const tree = match ? match[1] : 'dir'
  const path = match ? match[2] || '/' : selector
  if (tree === 'backends') {
    const parts = splitBackendsPath(path)
    return parts ? { space: 'backend', where: parts.backend, path: slashed(parts.rel) } : { space: 'backend', where: 'backends', path: slashed(path) }
  }
  const where = tree === 'ctx' || tree === 'context' ? 'context' : tree === 'dir' || tree === 'directory' ? 'directory' : tree
  return { space: 'virtual', where, path: slashed(path) }
}

/** The selector a rule or policy names a virtual end by. */
export function selectorOfEnd(end: PlaceEnd): string {
  if (end.space === 'backend') return `${end.where}:${end.path}`
  return `${end.where === 'context' ? 'ctx' : end.where === 'directory' ? 'dir' : end.where}:${end.path}`
}

export function describeEnd(end: PlaceEnd): string {
  if (end.space === 'backend') return `${end.where}${end.path === '/' ? '' : end.path}`
  return `${end.where === 'context' ? 'Context' : end.where === 'directory' ? 'Directory' : end.where} ${end.path}`
}

/**
 * Whether a source folder has sub-folders that can come along. A backend
 * folder and a directory-tree folder contain theirs. In a context tree a
 * deeper path is a narrower context, so a context folder stands alone.
 * `treeType` is the type of a tree with a name of its own; without it the
 * answer for such a tree is `null`.
 */
export function holdsSubfolders(end: PlaceEnd, treeType?: string): boolean | null {
  if (end.space === 'backend' || end.where === 'directory') return true
  if (end.where === 'context') return false
  return treeType === undefined ? null : treeType === 'directory'
}

const kindOf = (from: PlaceSpace, to: PlaceSpace) => `${from}-${to}` as PlacementKind

const FILING_ACTIONS = new Set(['link', 'store'])
const PLACING_ACTIONS = new Set(['link', 'unlink', 'store', 'unstore'])

/** A rule bound to a folder that does nothing but file or store what arrives there. */
export function isPlacementRule(rule: HookRule): boolean {
  const actions = rule.then || []
  return rulePaths(rule).length > 0
    && actions.some(action => FILING_ACTIONS.has(action.action))
    && actions.every(action => PLACING_ACTIONS.has(action.action))
}

function typeDetail(schema: unknown, mime: unknown): string | null {
  if (mime === 'image/*') return 'images only'
  if (typeof mime === 'string' && mime) return `${mime} only`
  if (typeof schema === 'string' && schema && schema !== 'file') return `${schema.replace(/^data\/schema\//, '').replace(/^message\//, '')} only`
  return null
}

const CONDITION_LABELS: Record<string, string> = {
  from: 'sender', to: 'recipient', subject: 'subject', body: 'text', sender: 'sender', url: 'link',
  filename: 'file name', attachment: 'attachment', channel: 'channel', thread: 'thread', platform: 'platform',
}

function conditionDetails(when: HookRule['when']): string[] {
  const out: string[] = []
  for (const [key, label] of Object.entries(CONDITION_LABELS)) {
    const value = when[key]
    if (value === undefined || value === null || value === '') continue
    out.push(typeof value === 'string' ? `${label} contains “${value}”` : `${label} matches`)
  }
  return out
}

// A rule names a backend by its address or as `<driver>:<address>`; the
// managed `workspace:<name>` backends are addresses as they stand.
const backendOfReference = (reference: string) => (reference.startsWith('workspace:') ? reference : reference.replace(/^[a-z][\w-]*:/i, ''))

function destinationsOf(action: HookRuleAction): PlaceEnd[] {
  if (action.action === 'link') {
    const paths = action.paths
    return (Array.isArray(paths) ? paths : typeof paths === 'string' ? [paths] : []).map(path => endOfSelector(String(path)))
  }
  if (action.action === 'store' && typeof action.to === 'string' && action.to) {
    return [{ space: 'backend', where: backendOfReference(action.to), path: slashed(typeof action.folder === 'string' ? action.folder : '') }]
  }
  return []
}

export function placementOfRule(rule: HookRule): Placement | null {
  if (!isPlacementRule(rule)) return null
  const from = rulePaths(rule).map(endOfSelector)
  const filing = rule.then.filter(action => FILING_ACTIONS.has(action.action))
  const to = filing.flatMap(destinationsOf)
  if (!from.length || !to.length) return null
  const first = filing[0]
  const verb: PlacementVerb = first.action === 'link' ? 'link' : first.mode === 'move' ? 'move' : 'copy'
  const subfolders = rule.when.path !== undefined && rule.when.pathExact === undefined && rule.when.eventPathExact === undefined
  const kept = filing.some(action => action.recursive === true)
  const details = [
    !subfolders ? 'this folder only' : kept ? 'with sub-folders' : 'sub-folders into one folder',
    typeDetail(rule.when.schema, rule.when.mime),
    ...conditionDetails(rule.when),
    filing.some(action => typeof action.key === 'string' && action.key.includes('{{YYYY}}')) ? 'named by date' : null,
    rule.approval === true ? 'asks first' : null,
  ].filter((detail): detail is string => !!detail)
  return {
    key: `rule:${rule.id}`, engine: 'rule', kind: kindOf(from[0].space, to[0].space), verb,
    name: rule.description || rule.id, from, to, details, enabled: rule.enabled !== false, rule,
  }
}

function placementOfPolicy(policy: StoragePolicy): Placement {
  const filing = policy.kind === 'filing'
  const details = [
    policy.recursive ? 'with sub-folders' : 'this folder only',
    typeDetail(policy.filter?.schema, policy.filter?.mime),
    policy.filter?.filename ? `file name ${policy.filter.filename}` : null,
    policy.targets.some(target => target.folder.includes('{{') || target.key) ? 'named by template' : null,
    !filing && policy.targets.some(target => target.recreateDirectories) ? 'empty folders too' : null,
    policy.targets.some(target => target.onConflict === 'rename') ? 'renames on a name clash' : null,
    policy.targets.some(target => target.onConflict === 'overwrite') ? 'overwrites on a name clash' : null,
  ].filter((detail): detail is string => !!detail)
  return {
    key: `policy:${policy.id}`, engine: 'policy', kind: 'virtual-backend', verb: filing ? 'copy' : 'mirror',
    name: policy.description || '', from: [endOfSelector(policy.path)],
    to: policy.targets.map(target => ({ space: 'backend' as const, where: target.backend, path: slashed(target.folder) })),
    details, enabled: policy.enabled, policy,
  }
}

/** Every placement of a workspace: its storage policies, then its placing rules. */
export function listPlacements(policies: StoragePolicy[], rules: HookRule[]): Placement[] {
  return [
    ...policies.map(placementOfPolicy),
    ...rules.map(placementOfRule).filter((placement): placement is Placement => placement !== null),
  ]
}

const sameRoot = (a: PlaceEnd, b: PlaceEnd) => a.space === b.space && a.where === b.where
const within = (path: string, root: string) => root === '/' || path === root || path.startsWith(`${root}/`)
/** One folder is the other or lies inside it. */
const overlap = (a: PlaceEnd, b: PlaceEnd) => sameRoot(a, b) && (within(a.path, b.path) || within(b.path, a.path))
const templated = (end: PlaceEnd) => end.path.includes('{{')
/** `inner` is a folder below `outer`. */
const insideOf = (inner: PlaceEnd, outer: PlaceEnd) => sameRoot(inner, outer) && inner.path !== outer.path && within(inner.path, outer.path)

/**
 * Placements that work against each other, by placement key: two that feed
 * each other (what one writes, the other picks up and writes back), and two
 * that put different folders into the same backend folder. Disabled ones are
 * left out.
 */
export function placementWarnings(placements: Placement[]): Map<string, string[]> {
  const warnings = new Map<string, string[]>()
  const warn = (placement: Placement, text: string) => warnings.set(placement.key, [...(warnings.get(placement.key) ?? []), text])
  const active = placements.filter(placement => placement.enabled)
  const title = (placement: Placement) => placement.name || describeEnd(placement.from[0])
  for (const [index, a] of active.entries()) {
    for (const b of active.slice(index + 1)) {
      const feeds = (x: Placement, y: Placement) => x.to.some(to => !templated(to) && y.from.some(from => overlap(to, from)))
      // A mirror already brings its backend folder into the tree folder, so a
      // rule filing that backend folder back there is the same thing twice.
      if (feeds(a, b) && feeds(b, a)) {
        warn(a, `Feeds “${title(b)}”, which feeds this one back.`)
        warn(b, `Feeds “${title(a)}”, which feeds this one back.`)
        continue
      }
      const shared = a.to.find(to => to.space === 'backend' && !templated(to) && b.to.some(other => sameRoot(to, other) && to.path === other.path))
      if (shared && !a.from.some(from => b.from.some(other => sameRoot(from, other) && from.path === other.path))) {
        warn(a, `“${title(b)}” stores into ${describeEnd(shared)} too. Files with the same name will clash.`)
        warn(b, `“${title(a)}” stores into ${describeEnd(shared)} too. Files with the same name will clash.`)
      }
    }
  }
  for (const placement of active) {
    const inside = placement.rule?.then.some(action => action.action === 'link' && action.recursive === true)
      ? placement.to.find(to => !templated(to) && placement.from.some(from => insideOf(to, from)))
      : undefined
    if (inside) warn(placement, `Files into ${describeEnd(inside)}, a sub-folder of its own source. Each “Apply to existing” files one level deeper.`)
  }
  return warnings
}

/**
 * The rule behind a placement that files: what arrives in the folder `from`
 * is filed into every folder of `to`. All are tree-qualified
 * (`backends:/workspace/home/Scans`, `ctx:/Travel`, `dir:/Trips`).
 *
 * With `subfolders` the sub-folders of `from` come along, recreated below
 * each destination. That is for a backend folder and a directory-tree folder
 * (see `holdsSubfolders`); a context folder is always one folder.
 */
export function buildLinkPlacementRule(id: string, from: string, to: string[], subfolders = false): HookRule {
  const source = endOfSelector(from)
  if (!/^[a-z][\w-]*:\//i.test(from) || !to.length) throw new Error('Choose a source folder and at least one destination.')
  // Rule paths are templates. A folder name must never be read as one.
  if ([from, ...to].some(path => path.includes('{{'))) throw new Error('Folder names cannot contain {{.')
  const ends = to.map(endOfSelector)
  const destinations = [...new Set(ends.map(selectorOfEnd))]
  if (ends.some(end => end.space !== 'virtual')) throw new Error('Choose a context or directory folder to file into.')
  if (destinations.some(path => path === selectorOfEnd(source))) throw new Error('The source and the destination are the same folder.')
  if (subfolders && holdsSubfolders(source) === false) throw new Error('A context folder is filed on its own. Sub-folders come along from a directory tree or a backend folder.')
  // Filed below itself, a sub-folder would be picked up again and nested deeper.
  if (subfolders && ends.some(end => insideOf(end, source))) throw new Error('With sub-folders, a destination cannot be inside the source folder.')
  const backend = source.space === 'backend'
  return {
    id,
    enabled: true,
    description: `${describeEnd(source)} → ${destinations.map(path => describeEnd(endOfSelector(path))).join(', ')}`,
    // A file may reach a backend folder through a policy or another rule, so a
    // backend source takes automated arrivals too. Filing by a rule emits no
    // events, which keeps two placements from chasing each other.
    ...(backend ? { cascade: true } : {}),
    when: {
      event: backend ? ['document.inserted', 'document.updated', 'document.linked'] : ['document.inserted', 'document.linked'],
      ...(subfolders ? { path: from } : { pathExact: from }),
    },
    then: destinations.map(path => ({ action: 'link', paths: [path], ...(subfolders ? { recursive: true } : {}) })),
  }
}
