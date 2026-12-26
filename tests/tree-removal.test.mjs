import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import { selectTreeRange, topLevelTreeSelection } from '../src/lib/tree-selection.ts'
import { backendTrashLocation } from '../src/lib/backend-trash.ts'
import { isSameDocumentFolder } from '../src/lib/document-drag.ts'
import { loadTreePickerUtils } from './load-tree-picker-utils.mjs'

const serviceSource = ts.createSourceFile('workspace.ts', readFileSync(new URL('../src/services/workspace.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true)
const targetCode = ts.transpileModule(serviceSource.statements.filter(node => ts.isFunctionDeclaration(node) && ['matchBackendByTreePath', 'backendFolderTarget', 'backendRemovalTarget', 'isStaleBackendRoot'].includes(node.name?.text)).map(node => node.getText(serviceSource)).join('\n'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText
const targets = { exports: {} }
vm.runInNewContext(targetCode, targets)

// The menu rows (components/common/context-menu) as the plain elements they
// render to: a row is a button whose children are its icon and its label, and
// a submenu is a collapsed button followed by its rows.
const menuRows = {
  MenuLevel: props => props.children,
  MenuItem: props => ({ type: 'button', props: { onClick: props.onSelect, children: [props.icon, props.label] } }),
  SubMenu: props => [{ type: 'button', props: { 'aria-expanded': false, children: [props.icon, props.label] } }, props.children],
  MenuSeparator: () => ({ type: 'div', props: { role: 'separator' } }),
  MenuLabel: props => ({ type: 'div', props }),
  MenuNote: props => ({ type: 'div', props }),
}
function loadInsertModule(file, dependencies) {
  const code = ts.transpileModule(readFileSync(new URL('../src/components/common/' + file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const exports = {}
  vm.runInNewContext(code, { exports, require: name => dependencies[name] })
  return exports
}
const jsx = (type, props) => ({ type, props })
const icons = new Proxy({}, { get: (_, name) => name })
const insertMenu = loadInsertModule('insert-menu.tsx', {
  './insert-kinds': loadInsertModule('insert-kinds.ts', { 'lucide-react': icons }),
  './context-menu': menuRows, 'lucide-react': icons, 'react/jsx-runtime': { jsx, jsxs: jsx },
})
const rowTypes = new Set([...Object.values(menuRows), insertMenu.InsertMenu])

function children(element) {
  if (Array.isArray(element)) return element.flatMap(children)
  if (!element || typeof element !== 'object') return []
  if (rowTypes.has(element.type)) return children(element.type(element.props))
  return [element, ...children(element.props?.children)]
}

function setup() {
  const slots = []
  let cursor = 0
  const react = {
    useState(initial) {
      const i = cursor++
      slots[i] ??= { value: typeof initial === 'function' ? initial() : initial }
      return [slots[i].value, next => { slots[i].value = typeof next === 'function' ? next(slots[i].value) : next }]
    },
    useRef(initial) { return slots[cursor++] ??= { current: initial } },
    useEffect() {}, useCallback: fn => fn,
  }
  const alerts = [], requests = [], selected = []
  const dependencies = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'lucide-react': icons,
    '@iconify/react': { Icon: 'icon' },
    '@/hooks/use-long-press-context-menu': {},
    '@/lib/utils': { cn: (...args) => args.filter(Boolean).join(' ') },
    '@/lib/backend-trash': { backendTrashLocation },
    '@/lib/tree-selection': { selectTreeRange, topLevelTreeSelection },
    '@/lib/document-drag': { isSameDocumentFolder },
    '@/components/toolbox/add/dropped-files': { isFileDrag: () => false },
    '@/components/toolbox/add/upload-manager': {},
    '@/lib/layer-style': {}, './LayerIconPicker': {},
    '@/components/common/context-menu-shell': { ContextMenuShell: 'menu' },
    '@/components/common/context-menu': menuRows,
    '@/components/common/action-menu': {},
    '@/services/workspace': targets.exports, '@/lib/tree-style': { useTreeAccordion: () => false }, '@/utils/color': {},
    '@/components/common/insert-menu': insertMenu,
    './tree-picker-utils': loadTreePickerUtils(),
  }
  const source = readFileSync(new URL('../src/components/menu/shared/MenuTreeView.tsx', import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}
  vm.runInNewContext(compiled, {
    exports, require: name => { assert.ok(name in dependencies, name); return dependencies[name] },
    confirm: () => true, alert: message => alerts.push(message), setTimeout, clearTimeout,
  })
  const node = { id: 'mail', name: 'mail', label: 'Mail', children: [], locked: false }
  const props = {
    root: { name: '/', children: [node] }, treeName: 'backends', isBackendsTree: true, selectedPath: '/mail',
    onSelect: path => selected.push(path),
    onRemovePath: (...args) => new Promise((resolve, reject) => requests.push({ args, resolve, reject })),
  }
  const render = () => { cursor = 0; return exports.MenuTreeView(props) }
  const find = (element, predicate) => children(element).find(predicate)
  const card = view => find(view, element => element.type?.name === 'CardNode')
  const open = () => {
    card(render()).props.onCtxMenu({ preventDefault() {}, stopPropagation() {}, clientX: 10, clientY: 10 }, '/mail', node)
    return find(render(), element => element.type?.name === 'CtxMenu')
  }
  return { render, find, card, open, alerts, requests, selected, props }
}

test('virtual Trash exposes restore and rejects ordinary tree drag and drop', async () => {
  const ui = setup()
  const path = '/Trash/workspace%3Ahome'
  const node = { id: 'trash', name: 'workspace%3Ahome', children: [], locked: true, metadata: { backendTrash: true } }
  ui.props.root.children = [node]
  ui.props.selectedPath = path
  const restored = [], discarded = []
  ui.props.onRestoreTrash = async path => { restored.push(path) }
  ui.props.onDiscardTrash = async path => { discarded.push(path) }
  ui.card(ui.render()).props.onCtxMenu({ stopPropagation() {}, clientX: 1, clientY: 1 }, path, node)
  const menu = ui.find(ui.render(), element => element.type?.name === 'CtxMenu')
  const content = menu.type(menu.props)
  const buttons = children(content).filter(element => element.type === 'button')
  assert.equal(buttons.length, 3, 'Open Trash, Restore and Empty Trash are available')
  const restore = buttons.find(element => element.props.children?.includes('Restore original paths'))
  await restore.props.onClick()
  assert.deepEqual(restored, [path])
  await buttons.find(element => element.props.children?.includes('Empty Trash')).props.onClick()
  assert.deepEqual(discarded, [path])
  const event = { preventDefault() {}, stopPropagation() {}, dataTransfer: { getData() { assert.fail('Trash cannot accept ordinary drops') } } }
  await ui.card(ui.render()).props.onDrop(path, event)
  let prevented = false
  ui.card(ui.render()).props.onDragStart(path, { preventDefault() { prevented = true } })
  assert.equal(prevented, true)
})

for (const outcome of ['success', 'error']) {
  test(`backend deletion shows pending status, releases menu overlay, prevents duplicates and clears on ${outcome}`, async () => {
    const ui = setup()
    ui.props.onDeleteBackendFolder = ui.props.onRemovePath
    const menu = ui.open()
    menu.props.path = '/workspace/home/Photos'
    const remove = menu.props.onDeleteBackendFolder
    const content = menu.type(menu.props)
    const button = ui.find(content, element => element.type === 'button' && element.props.children?.includes('Delete from backend'))
    const running = button.props.onClick()
    let view = ui.render()
    assert.equal(ui.requests.length, 1)
    assert.deepEqual(Array.from(ui.requests[0].args), ['/workspace/home/Photos'])
    assert.ok(ui.find(view, element => element.props?.role === 'status'))
    assert.equal(ui.find(view, element => element.type?.name === 'CtxMenu'), undefined, 'overlay closes before request finishes')
    assert.equal(ui.card(view).props.removingPaths.get('/workspace/home/Photos'), 'Deleting from backend…')
    ui.card(view).props.onSelect('/other/sent')
    assert.deepEqual(ui.selected, ['/other/sent'], 'navigation remains available')
    assert.equal(await remove('/workspace/home/Photos'), false)
    assert.equal(await remove('/workspace/home/Photos/child'), false)
    assert.equal(ui.requests.length, 1)
    assert.equal(await remove('/workspace/home'), false, 'cannot remove a parent while its child is being deleted')
    if (outcome === 'success') ui.requests[0].resolve(true)
    else ui.requests[0].reject(new Error('Purge failed'))
    await running
    view = ui.render()
    assert.equal(ui.find(view, element => element.props?.role === 'status'), undefined)
    assert.equal(ui.card(view).props.removingPaths.size, 0)
    assert.equal(ui.alerts.length, outcome === 'error' ? 1 : 0)
    assert.equal(typeof ui.open().props.onDeleteBackendFolder, 'function', 'removal becomes available again')
  })
}

const buttons = menu => children(menu.type(menu.props)).filter(e => e.type === 'button')
const label = button => (button.props.children || []).filter(c => typeof c === 'string').join('')

test('backend menu exposes one physical deletion and no virtual layer operations', () => {
  const ui = setup()
  Object.assign(ui.props, { onDeleteBackendFolder: async () => true, onLockLayer: async () => true, onUnlockLayer: async () => true, onDestroyLayer: async () => true, onFileInto: () => {}, onStoreOnBackend: () => {} })
  const menu = ui.open()
  menu.props.path = '/workspace/home/Photos'
  const labels = buttons(menu).map(label)
  assert.ok(labels.includes('Delete from backend'))
  assert.ok(labels.includes('File into a tree…'))
  assert.ok(labels.includes('Copy to another backend…'))
  for (const name of ['Remove', 'Remove with everything below', 'Lock', 'Unlock', 'Destroy layer', 'Layer', 'Mirror to', 'Copy to']) assert.ok(!labels.includes(name), name)
  menu.props.node = { ...menu.props.node, locked: true }
  assert.ok(!buttons(menu).map(label).includes('Unlock'))
  menu.props.path = '/workspace/home'
  assert.ok(!buttons(menu).map(label).includes('Delete from backend'), 'backend root is not a folder deletion target')
})

for (const treeName of ['context', 'directory']) {
  test(`${treeName} removal retains the appropriate recursion semantics`, async () => {
    const ui = setup()
    Object.assign(ui.props, { treeName, isBackendsTree: false })
    const menu = ui.open()
    const entries = buttons(menu)
    assert.equal(entries.map(label).includes('Remove with everything below'), treeName === 'context')
    const running = entries.find(b => label(b) === 'Remove').props.onClick()
    assert.equal(ui.requests[0].args[1], treeName === 'directory')
    ui.requests[0].resolve(true)
    await running
  })
}


test('Drive folder deletion is available only for writable descendants', () => {
  const ui = setup()
  ui.props.onDeleteBackendFolder = async () => true
  ui.props.backends = [{driver:'gdrive', address:'drive', enabled:true, treePath:'/gdrive/drive', capabilities:{mutableContainers:true}, config:{readOnly:false}}]
  const menu = ui.open()
  menu.props.path = '/gdrive/drive/Photos'
  assert.ok(buttons(menu).map(label).includes('Delete from backend'))
  menu.props.path = '/gdrive/drive'
  assert.ok(!buttons(menu).map(label).includes('Delete from backend'))
  menu.props.path = '/gdrive/drive/Photos'
  menu.props.backends[0].config.readOnly = true
  assert.ok(!buttons(menu).map(label).includes('Delete from backend'))
  menu.props.backends[0].config.readOnly = false
  menu.props.backends[0].enabled = false
  assert.ok(!buttons(menu).map(label).includes('Delete from backend'))
})

test('empty tree space offers document import and export at the root', async () => {
  const ui = setup()
  ui.props.isBackendsTree = false
  ui.props.treeName = 'context'
  const calls = []
  ui.props.onImportDocuments = async path => calls.push(['import', path])
  ui.props.onExportDocuments = async path => calls.push(['export', path])
  let prevented = false
  ui.render().props.onContextMenu({ defaultPrevented: false, preventDefault() { prevented = true }, stopPropagation() {}, clientX: 20, clientY: 30 })
  assert.equal(prevented, true)
  const menu = ui.find(ui.render(), element => element.type?.name === 'CtxMenu')
  const content = menu.type(menu.props)
  const text = element => children(element).filter(el => typeof el === 'object').map(el => el.props?.children).flat().filter(value => typeof value === 'string').join(' ')
  const buttons = children(content).filter(element => element.type === 'button')
  await buttons.find(button => text(button).includes('Import documents')).props.onClick()
  await buttons.find(button => text(button).includes('Export documents')).props.onClick()
  assert.deepEqual(calls, [['import', '/'], ['export', '/']])
})

test('range selection exposes a limited bulk menu with no document destruction', () => {
  const ui = setup()
  ui.props.selectedPath = '/mail'
  const card = ui.card(ui.render())
  card.props.onRangeSelect('/other', { preventDefault() {}, currentTarget: { closest: () => ({ querySelectorAll: () => [ { dataset: { treePath: '/mail' } }, { dataset: { treePath: '/other' } } ] }) } })
  card.props.onCtxMenu({ stopPropagation() {}, clientX: 10, clientY: 10 }, '/mail', { id: 'mail', name: 'mail', children: [] })
  const view = ui.render()
  const labels = children(view).filter(element => element.type === 'button').map(button => button.props.children)
  assert.ok(labels.includes('Copy paths'))
  assert.ok(labels.includes('Clear selection'))
  assert.ok(!labels.some(label => typeof label === 'string' && /destroy|purge/i.test(label)))
})


test('stale storage roots offer membership-only removal even with an obsolete system lock', async () => {
  const ui = setup()
  ui.props.backends = [{ driver: 's3', address: 'Universe', capabilities: {} }]
  ui.props.onDeleteBackendFolder = () => assert.fail('must not delete stored files')
  const menu = ui.open()
  menu.props.path = '/s3/Universe-@OVH'
  menu.props.node = { ...menu.props.node, name: 'Universe-@OVH', locked: true, lockedBy: ['system:backend:Universe-@OVH'] }
  const remove = buttons(menu).find(button => label(button) === 'Remove stale backend entry')
  assert.ok(remove)
  const running = remove.props.onClick()
  assert.deepEqual(Array.from(ui.requests[0].args), ['/s3/Universe-@OVH', true, false, false])
  ui.requests[0].resolve(true)
  await running
  assert.equal(ui.card(ui.render()).props.removingPaths.size, 0)
  menu.props.path = '/s3/Universe'
  assert.ok(!buttons(menu).some(button => label(button) === 'Remove stale backend entry'), 'configured CAS backend stays protected without a treePath')
  menu.props.path = '/s3/Universe-@OVH'
  menu.props.backends = undefined
  assert.ok(!buttons(menu).some(button => label(button) === 'Remove stale backend entry'), 'loading or failed inventory is not evidence that a backend was removed')
})

test('a folder menu groups its rows into New, Automate, Import and export, and Layer', () => {
  const ui = setup()
  Object.assign(ui.props, { treeName: 'context', isBackendsTree: false, onAddDocument: () => {}, onNewCanvas: () => {} })
  const menu = ui.open()
  const entries = buttons(menu)
  const groups = () => buttons(ui.open()).filter(b => b.props['aria-expanded'] === false).map(label)
  assert.deepEqual(groups(), ['New'])
  assert.ok(entries.map(label).includes('Folder'))
  assert.ok(entries.map(label).includes('Canvas…'))
  Object.assign(ui.props, {
    onFileInto: () => {}, onFolderRule: () => {}, onDownloadRule: () => {}, onImportDocuments: async () => {}, onExportSubtree: async () => {}, onLockLayer: async () => true,
    renderStorageMenu: (path) => ({ type: 'button', props: { 'aria-expanded': false, children: [`Mirror ${path}`] } }),
  })
  assert.deepEqual(groups(), ['New', 'Mirror /mail', 'Automate', 'Import and export', 'Layer'])
  const labels = buttons(ui.open()).map(label)
  for (const name of ['File into another folder…', 'Download linked content…', 'Other automation…', 'Import documents…', 'Export subtree…', 'Lock']) assert.ok(labels.includes(name), name)
  assert.ok(!labels.includes('Store on a backend…'), 'the storage submenus replace the single entry')
})

test('the backends tree offers New only on writable file folders', () => {
  const ui = setup()
  Object.assign(ui.props, { onAddDocument: () => {}, onNewCanvas: () => {} })
  const menu = ui.open()
  menu.props.path = '/imap/account/INBOX'
  assert.ok(!buttons(menu).some(b => b.props['aria-expanded'] !== undefined))
})
