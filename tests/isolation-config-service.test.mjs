import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const exports = {}
const source = readFileSync(new URL('../src/services/isolation-config.ts', import.meta.url), 'utf8')
const dependencies = { '@/lib/api': { api: {} }, '@/config/api': { API_ROUTES: { admin: {} } } }
vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, require: name => dependencies[name] })
const problems = message => JSON.parse(JSON.stringify(exports.isolationProblems(message)))

test('a refusal is split into one problem per setting', () => {
  assert.deepEqual(problems('HTTP 400: userQuota: Invalid byte size "x"; localFolderRoots: * cannot be combined with workspace isolation; list the folders'), [
    { setting: 'userQuota', message: 'Invalid byte size "x"' },
    { setting: 'localFolderRoots', message: '* cannot be combined with workspace isolation; list the folders' },
  ])
  assert.deepEqual(problems('Network error'), [{ setting: null, message: 'Network error' }])
})
