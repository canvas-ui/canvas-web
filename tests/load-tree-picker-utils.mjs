// The real tree-picker-utils (path building, search matching) for tests that
// compile tree components with stubbed dependencies.
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import * as searchText from '../src/lib/search-text.ts'

export function loadTreePickerUtils(react = { useRef: value => ({ current: value }) }) {
  const source = readFileSync(new URL('../src/components/menu/shared/tree-picker-utils.tsx', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  })
  const jsx = (type, props) => ({ type, props })
  const deps = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'lucide-react': new Proxy({}, { get: (_, name) => name }), '@/lib/search-text': searchText,
  }
  const exports = {}
  vm.runInNewContext(outputText, { exports, require: name => deps[name] ?? {} })
  return exports
}
