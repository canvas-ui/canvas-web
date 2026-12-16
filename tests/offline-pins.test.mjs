import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import vm from 'node:vm'
import ts from 'typescript'

const origin = 'https://canvas.test'
const target = { workspaceRef: 'team', path: '/Inbox/', treeName: 'context', treeType: 'context' }
const email = { id: 1, schema: 'data/schema/message/email', checksumArray: ['a:b'], locations: [{ url: 'stored://mail/original' }], data: { attachments: [{ url: 'stored://a/b' }] } }
const note = id => ({ id, schema: 'data/schema/note', data: { content: 'hello' } })

function fixture(docs, budgetBytes = 8 * 1024 ** 3) {
  const modules = new Map(), sizes = new Map(), stored = new Map(), scopes = new Map()
  const cache = {
    match: url => stored.get(url)?.clone(),
    put: (url, response) => stored.set(url, response),
  }
  const api = { getEnvelope(url, options) {
    assert.equal(options.headers['X-Canvas-Pin'], '1')
    const { pathname, searchParams } = new URL(url)
    if (!searchParams.has('page')) return { payload: docs.find(doc => doc.id === Number(pathname.split('/').pop())) }
    const start = (Number(searchParams.get('page')) - 1) * 50
    return { payload: docs.slice(start, start + 50), totalCount: docs.length }
  } }
  const overrides = {
    '@/config/api': { API_ROUTES: { workspaces: origin + '/rest/v2/workspaces' } },
    '@/lib/api': { api }, '@/components/workspace/workspace-start-dialog': {}, '@/lib/remote-mirror': {},
  }
  function load(path) {
    if (modules.has(path)) return modules.get(path)
    const exports = {}
    modules.set(path, exports)
    const code = ts.transpileModule(readFileSync(path, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText
    vm.runInNewContext(code, {
      exports, URL, URLSearchParams, Blob, Response, console, location: new URL(origin),
      localStorage: { getItem: () => null }, caches: { open: () => cache },
      fetch: async url => new Response(url.includes('format=email') ? '{"body":"hello"}' : 'attachment'),
      require: name => overrides[name] ?? load(resolve(name.startsWith('@/') ? 'src' : dirname(path), name.replace(/^@\//, '') + '.ts')),
    })
    return exports
  }
  overrides['@/lib/offline'] = {
    ...load(resolve('src/lib/offline.ts')),
    getOfflineSettings: () => ({ budgetBytes, enabled: true, excludedWorkspaces: [] }),
    pinnedSizes: () => new Map(sizes), getPinScope: id => scopes.get(id),
    savePinScope: scope => scopes.set(scope.id, scope), evictToBudget() {}, unpinExcept() {},
    recordEntry(url, kind, size, pinned) {
      assert.ok(stored.has(url) && pinned)
      sizes.set(url, size)
    },
  }
  return { ...load(resolve('src/services/offline.ts')), sizes, stored, cache }
}

test('email pins include paged listings, detail, versioned body and attachment', async () => {
  const { warmPinScope, sizes, stored } = fixture([...Array.from({ length: 50 }, (_, i) => ({ ...email, id: i + 2 })), email])
  const scope = await warmPinScope({ ...target, schema: email.schema })
  assert.equal(scope.documents, 51)
  assert.equal(scope.failed, 0)
  assert.equal(scope.bytes, [...sizes.values()].reduce((a,b) => a+b, 0))
  assert.equal(scope.urls.length, 2 + 51 * 4)
  const base = origin + '/rest/v2/workspaces/team/documents/1/content'
  assert.ok(stored.has(base))
  assert.equal((await stored.get(base + '?v=a%3Ab&format=email').json()).body, 'hello')
  assert.ok(stored.has(base + '?url=stored%3A%2F%2Fa%2Fb'))
  assert.ok(scope.urls.some(url => url.includes('allOf=data%2Fschema%2Fmessage%2Femail') && url.includes('page=2')))
})

test('inline documents use the shared budget and overlapping pins reuse bytes', async () => {
  const { warmPinScope, sizes } = fixture([note(1)], 1024)
  sizes.set('other', 1024)
  assert.equal((await warmPinScope(target)).truncated, true)
  sizes.clear()
  const scope = await warmPinScope(target)
  assert.ok(scope.bytes > 0)
  sizes.set('other', 1024 - scope.bytes)
  assert.equal((await warmPinScope(target)).truncated, false)
  const filtered = await warmPinScope({ ...target, schema: 'data/schema/note' })
  assert.notEqual(scope.id, filtered.id)
  assert.equal(filtered.truncated, true)
})

test('failed cache writes are reported and omitted from pinned bytes', async () => {
  const { warmPinScope, cache } = fixture([email])
  const put = cache.put
  cache.put = (url, response) => {
    if (url.includes('format=email')) throw new Error('quota exceeded')
    put(url, response)
  }
  const scope = await warmPinScope({ ...target, wholeWorkspace: true, path: '/' })
  assert.equal(scope.failed, 1)
  assert.ok(scope.urls.some(url => url.includes('scope=workspace')))
  assert.ok(!scope.urls.some(url => url.includes('format=email')))
})
