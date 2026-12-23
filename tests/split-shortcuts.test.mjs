import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const source = readFileSync(new URL('../src/lib/split-shortcuts.ts', import.meta.url), 'utf8')
const script = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText

function load(storage) {
  const exports = {}
  vm.runInNewContext(script, { exports, localStorage: storage, require: () => ({}) })
  return exports
}

test('split bindings swap, persist, disable and reset without consuming modified keys', () => {
  const values = new Map()
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) }
  const { matchSplitKey, setSplitKey } = load(storage)
  const match = key => matchSplitKey({ key })
  assert.deepEqual(['F2', 'F3', 'F5', 'F6'].map(match), ['view', 'edit', 'link', 'move'])
  for (const flag of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey', 'isComposing', 'defaultPrevented']) {
    assert.equal(matchSplitKey({ key: 'F5', [flag]: true }), undefined)
  }
  setSplitKey('view', 'F3')
  assert.equal(match('F2'), 'edit')
  assert.equal(load(storage).matchSplitKey({ key: 'F3' }), 'view')
  setSplitKey('link', '')
  assert.equal(match('F5'), undefined)
  setSplitKey('link', 'F6')
  assert.equal(match('F6'), 'link')
  setSplitKey()
  assert.equal(match('F6'), 'move')
  values.set('canvas:split-shortcuts', '{"view":"F6","edit":"F6","move":"F6","link":"F5"}')
  assert.equal(load(storage).matchSplitKey({ key: 'F6' }), 'move')
})

test('storage documents can be linked into folders but never moved out or overwritten', () => {
  const { splitPermissions } = load()
  const inbox = { treeName: 'backends', path: '/imap/mailbox/Inbox/Attachments' }
  const folder = { treeName: 'directory', path: '/Family' }
  assert.deepEqual({ ...splitPermissions(inbox, folder) }, { canLink: true, canMove: false })
  for (const target of [inbox, folder]) assert.deepEqual({ ...splitPermissions(folder, target) }, { canLink: false, canMove: false })
  assert.deepEqual({ ...splitPermissions(folder, { ...folder, path: '/Archive' }) }, { canLink: true, canMove: true })
})
