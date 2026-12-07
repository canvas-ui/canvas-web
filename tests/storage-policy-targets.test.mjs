import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

function load() {
  const exports = {}
  const source = readFileSync(new URL('../src/services/storage-policies.ts', import.meta.url), 'utf8')
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  vm.runInNewContext(code, { exports, require: name => { assert.equal(name, '@/lib/api'); return { api: {} } }, crypto })
  return exports
}

const can = (create, retire, directories = false) => ({ available: true, create, retire, directories, overwrite: retire })
const backends = [
  { address: 'workspace:home', driver: 'file', enabled: true },
  { address: 'workspace:data', driver: 'cacache', enabled: true },
  { address: 'Bucket', driver: 's3', enabled: true },
  { address: 'Archive', driver: 's3', enabled: true },
  { address: 'Photos', driver: 'gdrive', enabled: true },
  { address: 'Old', driver: 'file', enabled: false },
  { address: 'ReadOnly', driver: 'file', enabled: true },
]
const capabilities = {
  'workspace:home': can(true, true, true), 'workspace:data': can(true, true),
  Bucket: can(true, true), Archive: can(true, false), Photos: can(true, true), Old: can(true, true, true), ReadOnly: can(false, false),
}

test('policy targets follow what the workspace reports for each backend, not the driver', () => {
  const { policyTargetBackends } = load()
  const names = kind => Array.from(policyTargetBackends(backends, capabilities, kind), b => b.address)
  // A mirror removes what leaves the folder, so it needs a backend that can put it back.
  assert.deepEqual(names('mirror'), ['workspace:home', 'Bucket', 'Photos'])
  // A copy-only bucket still takes copies.
  assert.deepEqual(names('filing'), ['workspace:home', 'Bucket', 'Archive', 'Photos'])
  // A backend the workspace says nothing about is not offered.
  assert.deepEqual(Array.from(policyTargetBackends(backends, {}, 'filing')), [])
})
