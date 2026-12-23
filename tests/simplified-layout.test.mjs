import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const source = readFileSync(new URL('../src/lib/layout-mode.ts', import.meta.url), 'utf8')
const script = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText

function load(storage) {
  const exports = {}
  vm.runInNewContext(script, { exports, localStorage: storage, require: () => ({}) })
  return exports
}

test('Appearance defaults to Simplified and remembers explicit Classic and Strip selections', () => {
  const values = new Map()
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) }
  const layout = load(storage)
  assert.deepEqual(Array.from(layout.LAYOUT_OPTIONS, option => option.id), ['simplified', 'classic', 'strip'])
  assert.equal(layout.loadLayoutMode(), 'simplified')
  for (const mode of ['classic', 'strip', 'simplified']) {
    layout.setLayoutMode(mode)
    assert.equal(layout.loadLayoutMode(), mode)
    assert.equal(load(storage).loadLayoutMode(), mode)
  }
  values.set('canvas:layout', 'unknown')
  assert.equal(load(storage).loadLayoutMode(), 'simplified')
  assert.equal(load(undefined).loadLayoutMode(), 'simplified')
})
