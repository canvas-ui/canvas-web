import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import { buildLinkPlacementRule, describeEnd, endOfSelector, holdsSubfolders } from '../src/lib/placement.ts'

const tick = () => new Promise(resolve => setImmediate(resolve))

const load = (file, dependencies, globals = {}) => {
  const exports = {}
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: name => {
    assert.ok(name in dependencies, `Unexpected import ${name}`)
    return dependencies[name]
  }, ...globals })
  return exports
}

function runner(hooks) {
  const notices = [], listeners = new Map(), subscribed = []
  const socketService = {
    on(event, handler) { listeners.set(event, [...(listeners.get(event) || []), handler]); return () => socketService.off(event, handler) },
    off(event, handler) { listeners.set(event, (listeners.get(event) || []).filter(entry => entry !== handler)) },
    emit(event, payload) { if (event === 'subscribe') subscribed.push(payload.channel) },
  }
  const fire = (event, payload) => (listeners.get(event) || []).forEach(handler => handler(payload))
  const showProgress = toast => {
    notices.push(['start', toast])
    return { update: t => notices.push(['update', t]), done: t => notices.push(['done', t]), fail: t => notices.push(['fail', t]) }
  }
  const service = load('../src/services/rule-backfill.ts', { '@/lib/socket': { socketService }, './hooks': { getBackfillLimit: () => 2, ...hooks } }, {
    Error, Map, Promise, String, CustomEvent: class {}, window: { dispatchEvent() {} },
  })
  return { notices, showProgress, fire, listeners, subscribed, ...service }
}
const job = fields => ({ id: 'j1', ruleIds: ['a'], status: 'running', ruleIndex: 0, processed: 0, total: null, checked: 0, applied: 0, skipped: 0, failed: 0, error: null, ...fields })

test('the notice follows job events, ignores other jobs and stops listening when finished', async () => {
  const running = job({ ruleIds: ['a', 'b'] })
  let started
  const { notices, showProgress, fire, listeners, subscribed, startRuleBackfill } = runner({
    startBackfillJob: async (_workspace, body) => { started = body; return running },
    getBackfillJob: async () => running,
  })
  const run = startRuleBackfill(showProgress, 'work', ['a', 'b'])
  await tick()
  assert.equal(started.limit, 2)
  assert.equal(subscribed[0], 'workspace:work')
  fire('job.progress', { job: job({ id: 'other', processed: 99 }) })
  fire('job.progress', { job: job({ ruleIds: ['a', 'b'], processed: 2, total: 3, applied: 2 }) })
  assert.ok(notices.some(([kind, toast]) => kind === 'update' && /Rule 1\/2: 2 \/ 3 documents · 2 applied/.test(toast.description)))
  assert.ok(!notices.some(([, toast]) => /99/.test(toast.description || '')))
  fire('job.finished', { job: job({ ruleIds: ['a', 'b'], status: 'done', checked: 6, applied: 3, skipped: 1, failed: 2 }) })
  await run
  const [kind, result] = notices.at(-1)
  assert.equal(kind, 'done')
  assert.equal(result.variant, 'destructive')
  assert.match(result.description, /6 checked, 3 applied, 1 already there, 2 failed/)
  assert.deepEqual(listeners.get('job.progress'), [])
  assert.deepEqual(listeners.get('connect'), [])
})

test('skipped documents alone finish cleanly, and Cancel asks the server to stop', async () => {
  const cancelled = []
  const { notices, showProgress, fire, startRuleBackfill } = runner({
    startBackfillJob: async () => job(),
    getBackfillJob: async () => job(),
    cancelBackfillJob: async (_workspace, id) => { cancelled.push(id); return job() },
  })
  const run = startRuleBackfill(showProgress, 'work', ['a'])
  await tick()
  notices[0][1].action.onClick()
  assert.deepEqual(cancelled, ['j1'])
  assert.equal(notices.at(-1)[1].title, 'Cancelling…')
  fire('job.finished', { job: job({ status: 'cancelled', checked: 2, applied: 1, skipped: 1 }) })
  await run
  const [kind, result] = notices.at(-1)
  assert.deepEqual([kind, result.title, result.variant], ['done', 'Cancelled', undefined])
})

test('a reload picks running jobs up, and a socket reconnect catches up on a missed finish', async () => {
  let poll = job({ processed: 5, total: 9 })
  const { notices, showProgress, fire, resumeRuleBackfills } = runner({
    listBackfillJobs: async () => [job({ id: 'old', status: 'done' }), job({ processed: 5, total: 9 })],
    getBackfillJob: async () => poll,
  })
  await resumeRuleBackfills(showProgress, 'work')
  await tick()
  assert.equal(notices.filter(([kind]) => kind === 'start').length, 1)
  assert.match(notices[0][1].description, /5 \/ 9 documents/)
  poll = job({ status: 'failed', checked: 5, applied: 5, error: 'db closed' })
  fire('connect')
  await tick()
  const [kind, result] = notices.at(-1)
  assert.equal(kind, 'fail')
  assert.match(result.description, /5 checked, 5 applied: db closed/)
})

test('a run that cannot start says so instead of throwing', async () => {
  const { notices, showProgress, startRuleBackfill } = runner({ startBackfillJob: async () => { throw new Error('Rule not found') } })
  await startRuleBackfill(showProgress, 'work', ['a'])
  assert.equal(notices.at(-1)[0], 'fail')
  assert.match(notices.at(-1)[1].description, /Rule not found/)
})

// The panel rendered as plain objects, with its state kept between renders.
function placementPanel(source, { trees = [] } = {}) {
  const slots = [], order = [], saved = [], effects = []
  let cursor = 0, closed = 0
  const jsx = (type, props) => ({ type, props })
  const { LinkPlacementPanel } = load('../src/components/menu/shared/LinkPlacementPanel.tsx', {
    react: {
      useEffect(effect) { effects.push(effect) },
      useState(initial) {
        const index = cursor++
        if (!slots[index]) slots[index] = { value: typeof initial === 'function' ? initial() : initial }
        return [slots[index].value, value => { slots[index].value = typeof value === 'function' ? value(slots[index].value) : value }]
      },
    },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'lucide-react': {},
    '@/components/ui/button': { Button: 'Button' },
    '@/components/ui/use-toast': { useToast: () => ({ showToast() {}, showProgress() {} }) },
    '@/components/workspace/rule-review': { RuleReview: 'Review' },
    './LinkToCard': { LinkToCard: 'LinkToCard' },
    '@/components/common/document-action-dialog': { DocumentActionDialog: 'Dialog' },
    '@/lib/placement': { buildLinkPlacementRule, describeEnd, endOfSelector, holdsSubfolders },
    '@/services/hooks': { appendHookRules: async (_workspace, rule) => { saved.push(rule); order.push('saved') } },
    '@/services/rule-backfill': { startRuleBackfill: (_progress, workspace, ids) => {
      order.push(`backfill:${workspace}:${ids.join()}`)
      return new Promise(() => {}) // still running when the panel closes
    } },
    '@/services/workspace': { listWorkspaceTrees: async () => trees },
  }, { crypto: { randomUUID: () => 'abcdef12-0000' } })

  const render = () => { cursor = 0; effects.length = 0; return LinkPlacementPanel({ workspaceId: 'work', source, onClose() { closed++ }, onSaved() { order.push('listed') } }) }
  const nodes = node => Array.isArray(node) ? node.flatMap(nodes) : node && typeof node === 'object' ? [node, ...nodes(node.props?.children)] : []
  const text = node => Array.isArray(node) ? node.map(text).join('') : node && typeof node === 'object' ? text(node.props?.children) : typeof node === 'string' || typeof node === 'number' ? String(node) : ''
  return {
    order, saved, closed: () => closed,
    all: () => nodes(render()),
    confirm: ids => nodes(render()).find(node => node.type === 'Review').props.onConfirm(ids),
    button: label => nodes(render()).find(node => node.type === 'Button' && text(node) === label),
    subfolders: () => nodes(render()).find(node => node.type === 'label' && /Include sub-folders/.test(text(node)))?.props.children.find?.(child => child?.type === 'input'),
    notes: () => nodes(render()).filter(node => node.type === 'p').map(text),
    pick: (path, treeType) => nodes(render()).find(node => node.type === 'LinkToCard').props.onConfirm([path], { treeType, treeName: treeType }),
    // Runs the effects of the last render, as mounting would.
    async mount() { render(); for (const effect of [...effects]) effect(); await tick() },
  }
}

test('saving a placement stores its rule, hands existing documents to the server job and closes', async () => {
  const panel = placementPanel('backends:/workspace/home/photos')
  assert.equal(panel.button('Preview').props.disabled, true, 'nothing to save without a destination')
  panel.button('Add folder…').props.onClick()
  panel.pick('/photos', 'context')
  panel.button('Preview').props.onClick()
  assert.deepEqual(panel.order, [])
  await panel.confirm([1])
  await tick()
  assert.deepEqual(panel.order, ['saved', 'backfill:work:place-abcdef12', 'listed'])
  assert.equal(panel.closed(), 1)
  assert.equal(panel.saved[0].when.pathExact, 'backends:/workspace/home/photos')
  assert.deepEqual(panel.saved[0].then, [{ action: 'link', paths: ['ctx:/photos'] }])
})

test('sub-folders are offered for a directory folder, not for a context folder', async () => {
  const context = placementPanel('ctx:/Travel')
  assert.equal(context.subfolders(), undefined)

  const directory = placementPanel('dir:/Trips')
  directory.subfolders().props.onChange({ target: { checked: true } })
  directory.button('Add folder…').props.onClick()
  directory.pick('/Archive/Trips', 'directory')
  directory.button('Preview').props.onClick()
  await directory.confirm([])
  assert.deepEqual(directory.order, ['saved', 'listed'])
  await tick()
  assert.deepEqual(directory.saved[0].when, { event: ['document.inserted', 'document.linked'], path: 'dir:/Trips' })
  assert.deepEqual(directory.saved[0].then, [{ action: 'link', paths: ['dir:/Archive/Trips'], recursive: true }])

  // Sub-folders recreated in a context tree become contexts, which the panel says. In a directory tree they are plain folders.
  const mixed = placementPanel('dir:/Trips')
  const contexts = () => mixed.notes().filter(note => /becomes a context of the same name/.test(note)).length
  mixed.button('Add folder…').props.onClick()
  mixed.pick('/Travel', 'context')
  assert.equal(contexts(), 0)
  mixed.subfolders().props.onChange({ target: { checked: true } })
  assert.equal(contexts(), 1)
  assert.equal(directory.notes().some(note => /becomes a context/.test(note)), false)

  // A tree with a name of its own offers them once it is known to be a directory tree.
  const named = placementPanel('albums:/2026', { trees: [{ id: 't1', name: 'albums', type: 'directory' }] })
  assert.equal(named.subfolders(), undefined)
  await named.mount()
  assert.ok(named.subfolders())
})
