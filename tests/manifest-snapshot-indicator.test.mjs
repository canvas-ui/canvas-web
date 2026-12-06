import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

function setup() {
  const slots = [], handlers = new Map(), requests = [], toasts = [], timers = new Map()
  let cursor = 0, effects = [], nextTimer = 1
  const react = {
    useState(initial) {
      const index = cursor++
      slots[index] ??= { value: initial }
      return [slots[index].value, value => { slots[index].value = typeof value === 'function' ? value(slots[index].value) : value }]
    },
    useEffect(fn, deps) {
      const index = cursor++
      if (!slots[index] || deps.some((value, i) => value !== slots[index].deps[i])) {
        effects.push(() => { slots[index]?.cleanup?.(); slots[index] = { deps, cleanup: fn() } })
      }
    },
  }
  const socket = {
    on(name, fn) { handlers.set(name, fn); return () => handlers.delete(name) },
    off(name) { handlers.delete(name) },
  }
  const showToast = toast => toasts.push(toast)
  const jsx = (type, props) => ({ type, props })
  const dependencies = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'lucide-react': { Loader2: 'loader', X: 'x' },
    '@/lib/socket': { default: socket },
    '@/components/ui/use-toast': { useToast: () => ({ showToast }) },
    '@/services/workspace-backups': { getWorkspaceManifest: () => new Promise((resolve, reject) => requests.push({ resolve, reject })) },
  }
  const exports = {}
  const source = readFileSync(new URL('../src/components/notifications/ManifestSnapshotIndicator.tsx', import.meta.url), 'utf8')
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports, require: name => dependencies[name],
    setInterval() { assert.fail('The indicator must not poll') },
    setTimeout(fn) { const id = nextTimer++; timers.set(id, fn); return id },
    clearTimeout(id) { timers.delete(id) },
  })
  const settle = () => new Promise(resolve => setImmediate(resolve))
  return {
    requests, toasts, get timers() { return timers.size },
    render() {
      cursor = 0; effects = []
      const result = exports.ManifestSnapshotIndicator({ workspaceId: 'ws-1', workspaceName: 'Universe' })
      effects.forEach(fn => fn())
      return result
    },
    emit(name, payload) { handlers.get(name)?.(payload) },
    async answer(status) { requests.shift().resolve(status); await settle() },
    async refuse() { requests.shift().reject(new Error('403')); await settle() },
    elapse() { for (const [id, fn] of [...timers]) { timers.delete(id); fn() } },
    stop() { slots.forEach(slot => slot?.cleanup?.()); assert.equal(handlers.size, 0); assert.equal(timers.size, 0) },
  }
}
const job = (fields = {}) => ({ id: 'j1', kind: 'manifest', status: 'running', phase: 'writing', documents: 0, total: 1000, error: null, ...fields })
const event = (fields, workspaceId = 'ws-1') => ({ workspaceId, source: 'manifest', job: job(fields) })
const text = node => typeof node === 'string' || typeof node === 'number' ? String(node)
  : Array.isArray(node) ? node.map(text).join('') : text(node?.props?.children || '')

test('a snapshot shows once it has been seen running for a second, follows progress, and goes when it ends', async () => {
  const ui = setup()
  assert.equal(ui.render(), null)
  await ui.refuse() // not the owner: events only
  ui.emit('job.progress', event({ documents: 200 }, 'other'))
  ui.emit('job.progress', { workspaceId: 'ws-1', source: 'hook', job: { id: 'backfill', status: 'running' } })
  assert.equal(ui.timers, 0)
  ui.emit('job.progress', event({ documents: 200 }))
  assert.equal(ui.render(), null, 'not shown before it has run for a second')
  ui.emit('job.progress', event({ documents: 400 }))
  assert.equal(ui.timers, 1)
  ui.elapse()
  assert.match(text(ui.render()), /Writing recovery manifest.*400 \/ 1,000/)
  ui.emit('job.progress', event({ documents: 900 }))
  assert.match(text(ui.render()), /900 \/ 1,000/)
  ui.emit('job.progress', event({ documents: 1000, phase: 'uploading' }))
  assert.match(text(ui.render()), /Uploading recovery manifest/)
  ui.emit('job.finished', event({ status: 'done', documents: 1000 }))
  assert.equal(ui.render(), null)
  assert.deepEqual(ui.toasts, [])
  ui.stop()
})

test('a short snapshot never shows, and a failed one is reported', async () => {
  const ui = setup()
  ui.render()
  await ui.answer({ jobs: [] })
  ui.emit('job.progress', event({ documents: 10, phase: 'uploading' }))
  ui.emit('job.finished', event({ status: 'done' }))
  assert.equal(ui.timers, 0)
  assert.equal(ui.render(), null)
  ui.emit('job.finished', event({ id: 'j2', status: 'failed', error: 'ENOSPC: no space left on device' }))
  assert.equal(ui.toasts.length, 1)
  assert.match(ui.toasts[0].description, /Universe: ENOSPC/)
  assert.equal(ui.toasts[0].variant, 'destructive')
  ui.emit('job.finished', event({ id: 'j3', status: 'cancelled' }))
  assert.equal(ui.toasts.length, 1)
  ui.stop()
})

test('a snapshot already running at load shows at once, and a reconnect clears one that ended unseen', async () => {
  const ui = setup()
  ui.render()
  await ui.answer({ jobs: [job({ documents: 50000, total: 1000000 }), job({ id: 'old', status: 'done' })] })
  assert.match(text(ui.render()), /50,000 \/ 1,000,000/)
  ui.emit('connect')
  await ui.answer({ jobs: [job({ status: 'done' })] })
  assert.equal(ui.render(), null)
  // An answer that is older than an event does not undo it.
  ui.emit('connect')
  ui.emit('job.progress', event({ id: 'j9', documents: 5 }))
  ui.elapse()
  await ui.answer({ jobs: [] })
  assert.match(text(ui.render()), /5 \/ 1,000/)
  ui.stop()
})
