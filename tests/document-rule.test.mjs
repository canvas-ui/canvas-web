import { DOWNLOAD_FILTERS, websiteFilter } from '../src/lib/automation-preview.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import { documentRulePresets } from '../src/lib/document-rule.ts'
import { supportsBackendFolders } from '../src/lib/backend-folders.ts'
import { attachmentDestinationPreview } from '../src/lib/attachment-destination.ts'
import { describeEnd, endOfSelector } from '../src/lib/placement.ts'
import { splitBackendsPath } from '../src/lib/rule-paths.ts'

const doc = (schema, data, metadata = {}) => ({ id: 12, schema: `data/schema/${schema}`, data, metadata })
const email = doc('message/email', { from: { name: 'Accounts', address: 'accounts+uk@example.com' }, subject: 'Invoice (Q4) [123].', body: 'Total: $42.00\nDue soon' })
const slack = doc('message', { platform: 'slack', sender: { id: 'U123', name: 'Alex' }, text: 'Release v1.2?', channel: { id: 'C1' } }, { remoteId: '123.456' })
const whatsapp = doc('message', { platform: 'whatsapp', sender: { id: '123@s.whatsapp.net', name: 'Alex' }, text: 'Meet at 10?', channel: { id: 'group@g.us' } })

test('document presets use exact stable senders and escape literal regex seeds', () => {
  const presets = documentRulePresets(email)
  assert.deepEqual(presets[0].rule.when.from, { equals: 'accounts+uk@example.com' })
  for (const [id, field] of [['subject', 'subject'], ['body', 'body']]) {
    const pattern = presets.find(p => p.id === id).rule.when[field].regex
    assert.equal(new RegExp(pattern).test(email.data[field]), true)
    assert.equal(new RegExp(pattern).test('Unrelated invoice or body'), false)
  }
  assert.deepEqual(documentRulePresets(slack)[0].rule.when.sender, { equals: 'U123' })
})

test('thread roots and replies share a scoped rule, WhatsApp offers its stored conversation', () => {
  const thread = documentRulePresets(slack).find(p => p.id === 'thread').rule.when
  assert.deepEqual(thread.thread, { equals: '123.456' })
  assert.deepEqual(thread.channel, { equals: 'C1' })
  assert.deepEqual(thread.platform, { equals: 'slack' })
  const reply = { ...slack, data: { ...slack.data, threadId: '123.456' }, metadata: { remoteId: '123.999' } }
  assert.deepEqual(documentRulePresets(reply).find(p => p.id === 'thread').rule.when, thread)
  const wa = documentRulePresets(whatsapp)
  assert.equal(wa.some(p => p.id === 'thread'), false)
  assert.deepEqual(wa.find(p => p.id === 'channel').rule.when.channel, { equals: 'group@g.us' })
})

// Exercise the real builder serialization without mounting the settings page.
const source = ts.createSourceFile('rule-builder.tsx', readFileSync(new URL('../src/components/workspace/rule-builder.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
const names = new Set(['EVENT_OPTIONS', 'CONDITION_FIELDS', 'EXACT_FIELDS', 'conditionKey', 'TITLE_NAME', 'DATED_NAME', 'DOWNLOAD_KINDS', 'emptyAction', 'EMPTY_FORM', 'splitAlternatives', 'splitList', 'slugify', 'canKeepStorageSubfolders', 'exactContextSource', 'storagePathPreview', 'buildRule', 'parseRule', 'formFromPrefill', 'sourceBackend', 'backendRef', 'findBackend', 'qualified', 'isPathlessBackend'])
const statements = source.statements.filter(node => ts.isFunctionDeclaration(node) ? names.has(node.name.text) : ts.isVariableStatement(node) && node.declarationList.declarations.some(d => names.has(d.name.getText(source))))
const context = { DOWNLOAD_FILTERS, websiteFilter, supportsBackendFolders, describeEnd, endOfSelector, splitBackendsPath, crypto: globalThis.crypto }
vm.runInNewContext(ts.transpileModule(statements.map(s => s.getText(source)).join('\n') + '\nglobalThis.builder = { buildRule, parseRule, formFromPrefill, storagePathPreview, canKeepStorageSubfolders }', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText, context)
const { buildRule, parseRule, formFromPrefill, storagePathPreview, canKeepStorageSubfolders } = context.builder
// A store rule as the form holds it: one folder condition, a backend and a folder below its root.
const storeForm = (path, to, folder = '', field = 'path') => {
  const form = formFromPrefill({ kind: 'store', path })
  form.conditions = [{ field, value: path }]
  form.actions[0] = { ...form.actions[0], a: to, storeFolder: folder, recursive: canKeepStorageSubfolders(form.conditions) }
  return form
}
const plain = value => JSON.parse(JSON.stringify(value))
const pathBackend = { address: 'archive', driver: 'file', capabilities: { paths: true } }

test('send-file rules round-trip each channel, PDF filters, templates and download sources', () => {
  for (const driver of ['imap', 'slack', 'whatsapp']) {
    const action = { action: 'sendFile', source: 'attachments', driver, address: 'accounting', mime: 'application/pdf', filename: 'invoice', includeInline: true,
      message: 'Invoice {{file.name}}', ...(driver === 'imap' ? { to: ['ingest@example.com'], subject: 'Invoice: {{file.name}}' } : { target: 'conversation-1' }) }
    const rule = { id: 'send-invoice', enabled: true, when: { event: 'document.inserted', schema: 'email' }, then: [action] }
    assert.deepEqual(plain(buildRule(parseRule(rule))), rule)
    assert.equal(parseRule({ ...rule, then: [{ ...action, unknown: true }] }), null)
    const form = parseRule(rule)
    form.actions[0].a = ''
    assert.throws(() => buildRule(form), /sending account/)
    form.actions[0].a = 'accounting'; form.actions[0].b = ''
    assert.throws(() => buildRule(form), /destination/)
  }
  const rule = { id: 'send-download', enabled: true, when: { event: 'document.inserted' }, then: [
    { action: 'download', to: 'file:archive' },
    { action: 'sendFile', source: 'download', driver: 'slack', address: 'acme', target: 'C1' },
  ] }
  assert.deepEqual(plain(buildRule(parseRule(rule))), rule)
  const form = parseRule(rule)
  form.actions.shift()
  assert.throws(() => buildRule(form), /Download action before/)
})

test('extract-then-move-to-mail-folder survives edit/save/reopen', () => {
  const rule = { id: 'expenses', enabled: true, when: { event: 'document.inserted', schema: 'email', to: { equals: 'accounting@augmend.eu' } },
    then: [
      { action: 'extractAttachments', to: 'file:archive', mime: 'application/pdf', folder: 'Accounting', subfolder: '{{YYYY}}/{{MM}}', onConflict: 'rename' },
      { action: 'moveMessage', folder: 'INBOX/Accounting/{{YYYY}}/Expenses' },
    ] }
  assert.deepEqual(plain(buildRule(parseRule(rule), [pathBackend])), rule)
  const form = parseRule(rule)
  form.actions[1].a = '  '
  assert.throws(() => buildRule(form, [pathBackend]), /mail folder/)
})

test('PDF extraction and exact recipient survive edit/save/reopen', () => {
  const rule = { id: 'accounting', enabled: true, when: { event: 'document.inserted', schema: 'email', to: { equals: 'accounting@augmend.eu' } },
    then: [{ action: 'extractAttachments', to: 'file:archive', mime: 'application/pdf', folder: 'Accounting', subfolder: '{{YYYY}}/{{MM}}', onConflict: 'rename' }] }
  const form = parseRule(rule)
  assert.equal(form.conditions[0].field, 'toExact')
  assert.deepEqual(plain(buildRule(form, [pathBackend])), rule)
  form.actions[0].attachmentName = 'invoice'
  form.actions[0].includeInline = true
  form.actions[0].attachmentMime = 'application/pdf, image/*'
  const saved = buildRule(form, [pathBackend])
  assert.deepEqual(plain(saved.then[0].mime), ['application/pdf', 'image/*'])
  assert.equal(saved.then[0].filename, 'invoice')
  assert.deepEqual(plain(buildRule(parseRule(saved), [pathBackend])), plain(saved))
  assert.throws(() => buildRule(form, []), /support for folder paths/)
  form.actions[0].attachmentName = ''
  form.actions[0].attachmentInclude = '\\.(xml|pdf)$'
  form.actions[0].attachmentExclude = 'terms|proforma'
  const filtered = buildRule(form, [pathBackend])
  assert.deepEqual(plain(filtered.then[0].filename), { include: '\\.(xml|pdf)$', exclude: 'terms|proforma' })
  assert.deepEqual(plain(buildRule(parseRule(filtered), [pathBackend])), plain(filtered))
  form.actions[0].attachmentExclude = '['
  assert.throws(() => buildRule(form, [pathBackend]), /Invalid filename exclude/)
  form.actions[0].attachmentMime = ''
  assert.throws(() => buildRule(form, [pathBackend]), /MIME types/)
  assert.equal(parseRule({ ...rule, then: [{ ...rule.then[0], unknown: true }] }), null, 'unknown settings stay JSON-only')
})

test('exact email addresses accept pipe alternatives and round-trip without becoming regex', () => {
  for (const field of ['from', 'to']) {
    const rule = { id: 'accounting', enabled: true,
      when: { event: 'document.inserted', schema: 'email', [field]: { equals: ' accounting@augmentd.eu | invoice@augmentd.eu | faktury@augmentd.eu ' } },
      then: [{ action: 'link', paths: ['dir:/Emaily'] }] }
    const saved = buildRule(parseRule(rule))
    assert.deepEqual(plain(saved.when[field]), ['accounting@augmentd.eu', 'invoice@augmentd.eu', 'faktury@augmentd.eu'].map(equals => ({ equals })))
    assert.deepEqual(plain(buildRule(parseRule(saved))), plain(saved))
    const form = parseRule(saved)
    form.conditions = [{ field: `${field}Regex`, value: 'accounting|invoice' }]
    assert.deepEqual(plain(buildRule(form).when[field]), { regex: 'accounting|invoice' })
  }
})

test('attachment destination preview shows the selected root, appended month and actual result', () => {
  const sample = new Date(2026, 9, 16, 12)
  assert.deepEqual(attachmentDestinationPreview('file:archive', 'Accounting', '{{YYYY}}/{{MM}}', sample), {
    root: 'file:archive/Accounting', added: '2026/10', result: 'file:archive/Accounting/2026/10/<attachment filename>', date: '2026-10-16',
  })
  assert.equal(attachmentDestinationPreview('file:archive', 'Archive', '', sample).result, 'file:archive/Archive/<attachment filename>')
  assert.equal(attachmentDestinationPreview('file:archive', '', '{{YYYY}}/{{MM}}', sample).result, 'file:archive/2026/10/<attachment filename>')
})

test('store wizard defaults to copy and cannot save a move without its source', () => {
  const form = storeForm('ctx:/Architecture', 'file:archive')
  assert.equal(buildRule(form, [pathBackend]).then[0].mode, 'copy')
  form.actions[0].storeMode = 'move'
  assert.throws(() => buildRule(form), /Choose the source backend/)
  form.actions[0].storeFrom = 'workspace:data'
  const saved = buildRule(form, [pathBackend])
  assert.equal(saved.then[0].from, 'workspace:data')
  assert.deepEqual(plain(buildRule(parseRule(saved), [pathBackend])), plain(saved))
})

test('Context storage uses one explicit insertion destination and recreates its full path', () => {
  for (const path of ['context:/foo/bar/baz', 'ctx:/foo/bar/baz']) {
    const form = storeForm(path, 'file:archive', 'Archive', 'eventPathExact')
    const rule = buildRule(form, [pathBackend])
    assert.equal(rule.when.path, undefined)
    assert.match(rule.when.eventPathExact, /^(ctx|context):\/foo\/bar\/baz$/)
    assert.equal(rule.then[0].recursive, true)
    assert.equal(rule.then[0].pathMode, 'full')
    assert.deepEqual(plain(buildRule(parseRule(rule), [pathBackend])), plain(rule))
    const preview = storagePathPreview(form.actions[0], form.conditions, { ...pathBackend, treePath: '/workspace/home' })
    assert.equal(preview.root, 'backends:/workspace/home/Archive')
    assert.equal(preview.recreated, 'foo/bar/baz')
    assert.equal(preview.result, 'backends:/workspace/home/Archive/foo/bar/baz/<original filename>')
    form.actions[0].storeFolder = ''
    assert.equal(storagePathPreview(form.actions[0], form.conditions, pathBackend).result, 'file:archive/foo/bar/baz/<original filename>')
    form.actions[0].recursive = false
    assert.equal(storagePathPreview(form.actions[0], form.conditions, pathBackend).result, 'file:archive/<original filename>')
  }
})

test('Context subtree rules preserve relative filing paths', () => {
  for (const [field, value] of [['path', 'ctx:/foo'], ['pathExact', 'ctx:/foo'], ['eventPathExact', 'ctx:/foo | ctx:/bar']]) {
    const form = storeForm('ctx:/foo', 'file:archive')
    form.conditions = [{ field, value }]
    const rule = buildRule(form, [pathBackend])
    assert.equal(rule.then[0].recursive, true)
    assert.equal(rule.then[0].pathMode, undefined)
  }
})

test('copy and move recreate paths on any backend that advertises support', () => {
  for (const mode of ['copy', 'move']) {
    const form = storeForm('dir:/Projects', 'file:archive', 'Archive')
    form.actions[0].storeMode = mode
    form.actions[0].storeFrom = 'source'
    const rule = buildRule(form, [pathBackend])
    assert.equal(rule.then[0].recursive, true)
    assert.equal(rule.then[0].mode, mode)
    assert.equal(rule.then[0].folder, 'Archive')
    assert.equal(rule.then[0].from, 'source')
    assert.deepEqual(plain(buildRule(parseRule(rule), [pathBackend])), plain(rule))
  }
})

test('backends without folder controls discard hidden path options when saved', () => {
  for (const backend of [undefined, { ...pathBackend, capabilities: { paths: false } }, { ...pathBackend, capabilities: {} }]) {
    const backends = backend ? [backend] : []
    const form = storeForm('dir:/Projects', backend?.address || 'unknown', 'Hidden')
    const saved = buildRule(form, backends).then[0]
    assert.equal(saved.folder, undefined)
    assert.equal(saved.recursive, undefined)
    assert.equal(saved.pathMode, undefined)
  }
})

test('recursive linking from a backend into a context tree is preserved by the rule wizard', () => {
  const form = parseRule({ id: 'forward', enabled: true, when: { event: 'document.linked', path: 'backends:/workspace/home/Architecture' }, then: [{ action: 'link', paths: ['ctx:/Architecture'], recursive: true }] })
  assert.deepEqual(plain(buildRule(form).then), [{ action: 'link', paths: ['ctx:/Architecture'], recursive: true }])
})

test('email and chat presets survive edit/save/reopen with all conditions intact', () => {
  for (const document of [email, slack, whatsapp, doc('tab', { url: 'https://example.com/a?q=(b)' })]) {
    for (const preset of documentRulePresets(document)) {
      const form = formFromPrefill({ kind: 'document', rule: preset.rule })
      assert.equal(form.id, null)
      form.actions[0].a = '/Work'
      const saved = buildRule(form)
      assert.deepEqual(plain(saved.when), preset.rule.when, preset.id)
      const reopened = parseRule(saved)
      assert.ok(reopened, preset.id)
      assert.deepEqual(plain(buildRule(reopened)), plain(saved))
    }
  }
})

test('empty and invalid regex conditions cannot silently become match-all rules', () => {
  const form = formFromPrefill({ kind: 'document', rule: documentRulePresets(email).find(p => p.id === 'body').rule })
  form.actions[0].a = '/Work'
  form.conditions[0].value = ''
  assert.throws(() => buildRule(form), /Enter a value/)
  form.conditions[0].value = '['
  assert.throws(() => buildRule(form), /Invalid regular expression/)
  form.conditions[0].value = 'invoice|receipt'
  assert.deepEqual(plain(buildRule(form).when.body), { regex: 'invoice|receipt' })
})

test('exact identifiers containing pipes remain a single identifier', () => {
  const preset = documentRulePresets({ ...whatsapp, data: { ...whatsapp.data, channel: { id: 'one|two' } } }).find(p => p.id === 'channel')
  const form = formFromPrefill({ kind: 'document', rule: preset.rule })
  form.actions[0].a = '/Work'
  assert.deepEqual(plain(buildRule(form).when.channel), { equals: 'one|two' })
})

test('saving a rule appends to the latest file, starts the file when there is none, and refuses failed or malformed reads', async () => {
  const file = ts.createSourceFile('hooks.ts', readFileSync(new URL('../src/services/hooks.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true)
  const source = file.statements.filter(node => ts.isFunctionDeclaration(node) && ['updateHookRules', 'appendHookRules'].includes(node.name.text)).map(node => node.getText(file)).join('\n')
  let content = JSON.stringify({ $schema: 'canvas.hook-rules/v1', custom: 'keep', rules: [{ id: 'added-by-another-editor' }] })
  let fail = null
  const writes = []
  const context = { exports: {}, Error, RULES_PATH: 'rules.json', hooksBase: workspace => `/workspaces/${workspace}/hooks`,
    api: { get: async () => { if (fail) throw fail; return { content } } },
    saveHook: async (_ws, _path, value) => writes.push(JSON.parse(value)) }
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, context)
  const rule = { ...documentRulePresets(email)[0].rule, id: 'new-rule' }
  await context.exports.appendHookRules('workspace', rule)
  assert.equal(writes[0].custom, 'keep')
  assert.deepEqual(writes[0].rules.map(r => r.id), ['added-by-another-editor', 'new-rule'])
  await context.exports.appendHookRules('workspace', { ...rule, id: 'added-by-another-editor' })
  assert.equal(writes.length, 1, 'a rule that is there already is not written again')
  for (const invalid of ['{', '{}']) {
    content = invalid
    await assert.rejects(context.exports.appendHookRules('workspace', rule), /Fix it under Developer tools/)
  }
  fail = new Error('Offline')
  await assert.rejects(context.exports.appendHookRules('workspace', rule), /Offline/)
  assert.equal(writes.length, 1)
  fail = Object.assign(new Error('Hook not found'), { statusCode: 404 })
  await context.exports.appendHookRules('workspace', rule)
  assert.deepEqual(writes[1], { $schema: 'canvas.hook-rules/v1', rules: [rule] })
})

 test('download source-deletion toggle round trips', () => {
  const rule = { id: 'download', enabled: true, when: { event: 'document.linked', path: 'ctx:/foo' }, then: [
    { action: 'download', to: 'file:archive', folder: 'foo', recursive: true, deleteSource: true },
  ] }
  const form = parseRule(rule)
  assert.equal(form.actions[0].deleteSource, true)
  assert.deepEqual(plain(buildRule(form, [pathBackend]).then), rule.then)
})


test('download folder options follow backend selection while Canvas filing stays intact', () => {
  const rule = { id: 'capture', enabled: true, when: { event: 'document.linked', path: 'ctx:/IT/db' }, then: [
    { action: 'download', to: 'file:archive', kind: 'page', folder: 'Pages', recursive: true, insert: ['ctx:/IT/db'], tags: ['website'] },
  ] }
  const form = parseRule(rule)
  assert.deepEqual(plain(buildRule(form, [pathBackend])), rule)
  const home = { address: 'workspace:home', driver: 'file', capabilities: { paths: true } }
  for (const selection of ['workspace:home', '']) {
    form.actions[0].a = selection
    const saved = buildRule(form, [home])
    assert.equal(saved.then[0].to, 'workspace:home')
    assert.equal(saved.then[0].folder, 'Pages')
    assert.equal(saved.then[0].recursive, true)
    assert.deepEqual(plain(buildRule(parseRule(saved), [home])), plain(saved))
  }
  const store = storeForm('ctx:/IT/db', 'workspace:home', 'Pages')
  assert.equal(buildRule(store, [home]).then[0].folder, 'Pages')
  assert.equal(buildRule(store, [home]).then[0].recursive, true)
  for (const backend of [
    { address: 'workspace:data', driver: 'cas', capabilities: { paths: false, blobs: true } },
    { address: 'flat', driver: 'custom', capabilities: { paths: false } },
  ]) {
    form.actions[0].a = backend.address
    const action = buildRule(form, [backend]).then[0]
    assert.equal(action.folder, undefined)
    assert.equal(action.recursive, undefined)
    assert.deepEqual(plain(action.insert), ['ctx:/IT/db'])
    assert.deepEqual(plain(action.tags), ['website'])
    assert.equal(action.kind, 'page')
  }
})


test('backend-reported path support controls rules regardless of address or driver name', () => {
  for (const address of ['workspace:home', 'workspace:data', 'custom-store']) {
    for (const paths of [true, false]) {
      const backend = { address, driver: 'plugin-driver', capabilities: { paths } }
      const form = storeForm('ctx:/IT/db', address, 'Archive', 'eventPathExact')
      const action = buildRule(form, [backend]).then[0]
      assert.equal(supportsBackendFolders(backend), paths)
      assert.equal(action.folder, paths ? 'Archive' : undefined)
      assert.equal(action.recursive, paths ? true : undefined)
      assert.equal(action.pathMode, paths ? 'full' : undefined)
    }
  }
  assert.equal(supportsBackendFolders({ capabilities: {} }), false)
})

test('folder automation and monthly expense preset retain the selected source', () => {
  const path = 'dir:/Upload/Doklady'
  assert.equal(formFromPrefill({ kind: 'folder', path }).conditions[0].value, path)
  const rule = plain(buildRule(formFromPrefill({ kind: 'expenses', path }), []))
  assert.equal(rule.when.pathExact, path)
  assert.deepEqual(rule.when.mime, ['application/pdf', 'image/*'])
  assert.deepEqual(rule.then, [{ action: 'link', paths: ['dir:/Uctovne Doklady/{{YYYY}}/{{MM}}/Vydavky'] }])
  assert.deepEqual(plain(buildRule(parseRule(rule), [])), rule)
})

test('folder download presets include saved links, keep one disk folder and preserve link placements', () => {
  const home = { address: 'workspace:home', driver: 'file', capabilities: { paths: true } }
  const form = formFromPrefill({ kind: 'download', path: 'ctx:/Hudba' })
  const auto = buildRule(form, [home])
  assert.equal(auto.when.schema, undefined)
  assert.deepEqual(plain(auto.when.event), ['document.inserted', 'document.linked'])
  assert.deepEqual(plain(auto.then), [{ action: 'download', to: 'workspace:home', folder: 'Hudba' }])
  form.conditions = [form.conditions[0], { field: 'urlHost', value: 'youtube.com | youtu.be' }, { field: 'urlRegex', value: DOWNLOAD_FILTERS.video.regex }]
  form.actions[0].dlKind = 'video'
  const video = buildRule(form, [home])
  assert.deepEqual(plain(video.when.url.host), ['youtube.com', 'youtu.be'])
  assert.deepEqual(plain(buildRule(parseRule(video), [home])), plain(video))
  const pattern = new RegExp(video.when.url.regex, 'i')
  for (const url of ['https://youtu.be/abcdefghijk?t=10', 'https://music.youtube.com/watch?list=X&v=abcdefghijk', 'https://youtube.com/shorts/abcdefghijk']) assert.ok(pattern.test(url), url)
  for (const url of ['https://youtube.com/@Example', 'https://youtube.com/playlist?list=X', 'https://notyoutube.com/watch?v=abcdefghijk']) assert.ok(!pattern.test(url), url)
})

test('website filters and link types can be specified without regex input', () => {
  assert.deepEqual(websiteFilter('www.example.com, https://example.org/'), ['example.com', 'example.org'])
  assert.throws(() => websiteFilter('example.org/something'), /website names/)
  assert.match('https://example.org/notes.pdf?download=1', new RegExp(DOWNLOAD_FILTERS.documents.regex))
  assert.doesNotMatch('https://example.org/?url=notes.pdf', new RegExp(DOWNLOAD_FILTERS.documents.regex))
})
