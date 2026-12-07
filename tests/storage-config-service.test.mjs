import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

function setup() {
  const calls = []
  const dependencies = {
    '@/lib/api': { api: {
      get: async (url, options) => { calls.push({ method: 'GET', url, options }); return {} },
      put: async (url, body, options) => { calls.push({ method: 'PUT', url, body, options }); return {} },
      post: async (url, body, options) => { calls.push({ method: 'POST', url, body, options }); return { ok: true } },
    } },
    '@/config/api': { API_ROUTES: { admin: { storageConfig: '/rest/v2/admin/storage-config' } } },
  }
  const exports = {}
  const source = readFileSync(new URL('../src/services/storage-config.ts', import.meta.url), 'utf8')
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  vm.runInNewContext(code, { exports, require: name => { assert.ok(name in dependencies, name); return dependencies[name] } })
  return { service: exports, calls }
}

const draft = (secretAccessKey) => ({
  enabled: true,
  endpoint: 'https://s3.example.com',
  region: 'eu-central-1',
  accessKeyId: 'AKIA1',
  forcePathStyle: null,
  bucket: 'canvas-{user}',
  prefix: '{workspace}',
  createBucket: true,
  keepLocalCopy: false,
  secretAccessKey,
})

// Bodies come from another realm (vm), so compare them as plain JSON values.
const plain = value => JSON.parse(JSON.stringify(value))

test('a save leaves a blank or untouched secret out so the stored one is kept', async () => {
  const { service, calls } = setup()
  await service.saveStorageConfig(draft(undefined))
  await service.saveStorageConfig(draft('   '))
  for (const call of calls) {
    assert.equal(call.method, 'PUT')
    assert.equal(call.url, '/rest/v2/admin/storage-config')
    assert.equal('secretAccessKey' in call.body.default, false)
    assert.equal(call.body.default.forcePathStyle, null)
    assert.equal('secretAccessKeySet' in call.body.default, false)
    assert.equal(call.options.quiet, true)
  }
})

test('a save sends a cleared secret as null and a new one as typed', async () => {
  const { service, calls } = setup()
  await service.saveStorageConfig(draft(null))
  await service.saveStorageConfig(draft('s3cr3t'))
  assert.equal(calls[0].body.default.secretAccessKey, null)
  assert.ok('secretAccessKey' in calls[0].body.default)
  assert.equal(calls[1].body.default.secretAccessKey, 's3cr3t')
  assert.deepEqual(Object.keys(calls[1].body), ['default'])
})

test('the test call sends the settings as edited and the sample workspace name', async () => {
  const { service, calls } = setup()
  await service.testStorageConfig(draft(undefined), '  projects ')
  await service.testStorageConfig(draft('new'), '')
  assert.equal(calls[0].method, 'POST')
  assert.equal(calls[0].url, '/rest/v2/admin/storage-config/test')
  const { secretAccessKey: _unset, ...settings } = draft(undefined)
  assert.deepEqual(plain(calls[0].body), { default: settings, workspace: 'projects' })
  assert.deepEqual(plain(calls[1].body), { default: draft('new') })
})

test('a refused save is split into problems named by their setting', () => {
  const { service } = setup()
  const message = 'HTTP 400: default.bucket: unknown placeholder {team}; the placeholders are {user}, {userId}, {workspace}, {workspaceId}; '
    + 'default.prefix: bucket and prefix together must differ for every workspace; use {workspaceId}, or {workspace} together with {user} or {userId}; '
    + 'default.secretAccessKey: required while the default is enabled; '
    + 'default.secretAccessKeySet: unknown setting'
  assert.deepEqual(plain(service.storageConfigProblems(message)), [
    { field: 'bucket', message: 'Unknown placeholder {team}; the placeholders are {user}, {userId}, {workspace}, {workspaceId}' },
    { field: 'prefix', message: 'Bucket and prefix together must differ for every workspace; use {workspaceId}, or {workspace} together with {user} or {userId}' },
    { field: 'secretAccessKey', message: 'Required while the default is enabled' },
    { field: null, message: 'default.secretAccessKeySet: unknown setting' },
  ])
})
