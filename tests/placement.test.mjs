import test from 'node:test'
import assert from 'node:assert/strict'
import { buildLinkPlacementRule, describeEnd, endOfSelector, holdsSubfolders, isPlacementRule, listPlacements, placementOfRule, placementWarnings, selectorOfEnd } from '../src/lib/placement.ts'

const events = ['document.inserted', 'document.linked']
const rule = (id, when, then, extra = {}) => ({ id, when: { event: events, ...when }, then, ...extra })
const policy = (id, path, targets, extra = {}) => ({
  id, enabled: true, kind: 'mirror', path, recursive: true,
  targets: targets.map(([backend, folder]) => ({ backend, folder, recursive: true, recreateDirectories: false })), ...extra,
})

test('a selector names a folder of a tree or of a backend', () => {
  assert.deepEqual(endOfSelector('backends:/workspace/home/Scans/Invoices'), { space: 'backend', where: 'workspace:home', path: '/Scans/Invoices' })
  assert.deepEqual(endOfSelector('backends:/device/laptop/photos'), { space: 'backend', where: 'photos', path: '/' })
  assert.deepEqual(endOfSelector('backends:/imap/me@example.com/INBOX'), { space: 'backend', where: 'me@example.com', path: '/INBOX' })
  assert.deepEqual(endOfSelector('dir:/Archive'), { space: 'virtual', where: 'directory', path: '/Archive' })
  assert.deepEqual(endOfSelector('/Travel/'), { space: 'virtual', where: 'directory', path: '/Travel' })
  assert.deepEqual(endOfSelector('ctx:/Travel/'), { space: 'virtual', where: 'context', path: '/Travel' })
  assert.deepEqual(endOfSelector('projects:/a'), { space: 'virtual', where: 'projects', path: '/a' })
  assert.equal(selectorOfEnd(endOfSelector('ctx:/Travel')), 'ctx:/Travel')
  assert.equal(describeEnd(endOfSelector('dir:/Archive/Receipts')), 'Directory /Archive/Receipts')
  assert.equal(describeEnd({ space: 'backend', where: 'workspace:home', path: '/' }), 'workspace:home')
})

test('policies and placing rules read as one list of the four kinds', () => {
  const rules = [
    rule('scans', { path: 'backends:/workspace/home/Scans' }, [{ action: 'link', paths: ['dir:/Archive/Receipts'], recursive: true }]),
    rule('foo-mail', { schema: 'email', subject: 'FOO', pathExact: 'backends:/imap/me@example.com/INBOX' }, [{ action: 'link', paths: ['/work/projects/FOO'] }]),
    rule('ctx-to-dir', { pathExact: 'ctx:/Travel' }, [{ action: 'link', paths: ['dir:/Trips'] }]),
    rule('offsite', { schema: 'file', path: 'backends:/workspace/home/Invoices' }, [{ action: 'store', to: 's3:archive', folder: 'Invoices', recursive: true }], { enabled: false }),
    rule('photos', { schema: 'file', mime: 'image/*', path: '/Travel' }, [{ action: 'store', to: 'workspace:home', folder: 'Photos', mode: 'move', key: '{{YYYY}}/{{MM}}/{{basename}}{{ext}}' }]),
    rule('mail', { schema: 'email', from: 'a@b.c' }, [{ action: 'link', paths: ['/urgent'] }]),
    rule('tagged', { path: '/Travel' }, [{ action: 'link', paths: ['/x'] }, { action: 'tag', tags: ['t'] }]),
  ]
  assert.deepEqual(rules.map(isPlacementRule), [true, true, true, true, true, false, false])

  const placements = listPlacements([
    policy('acct', 'ctx:/Accounting', [['workspace:home', 'Accounting'], ['nas', 'Accounting']]),
    policy('receipts', 'dir:/Receipts', [['nas', 'Receipts/{{YYYY}}']], { kind: 'filing', recursive: false, filter: { schema: 'file', mime: 'image/*' } }),
  ], rules)
  assert.deepEqual(placements.map(p => [p.key, p.kind, p.verb, p.enabled]), [
    ['policy:acct', 'virtual-backend', 'mirror', true],
    ['policy:receipts', 'virtual-backend', 'copy', true],
    ['rule:scans', 'backend-virtual', 'link', true],
    ['rule:foo-mail', 'backend-virtual', 'link', true],
    ['rule:ctx-to-dir', 'virtual-virtual', 'link', true],
    ['rule:offsite', 'backend-backend', 'copy', false],
    ['rule:photos', 'virtual-backend', 'move', true],
  ])
  const byKey = Object.fromEntries(placements.map(p => [p.key, p]))
  assert.deepEqual(byKey['policy:acct'].to.map(describeEnd), ['workspace:home/Accounting', 'nas/Accounting'])
  assert.deepEqual(byKey['policy:receipts'].details, ['this folder only', 'images only', 'named by template'])
  assert.deepEqual(byKey['rule:scans'].details, ['with sub-folders'])
  assert.deepEqual(byKey['rule:foo-mail'].details, ['this folder only', 'email only', 'subject contains “FOO”'])
  assert.deepEqual(byKey['rule:photos'].details, ['sub-folders into one folder', 'images only', 'named by date'])
})

test('placements that feed each other or share a backend folder are flagged', () => {
  const mirror = policy('acct', 'ctx:/Accounting', [['workspace:home', 'Accounting']])
  const back = rule('back', { path: 'backends:/workspace/home/Accounting/2026' }, [{ action: 'link', paths: ['ctx:/Accounting/2026'], recursive: true }])
  const other = policy('other', 'dir:/Bills', [['workspace:home', 'Accounting']])
  const dated = policy('dated', 'dir:/Photos', [['workspace:home', 'Accounting/{{YYYY}}']], { kind: 'filing' })
  const unrelated = rule('scans', { path: 'backends:/workspace/home/Scans' }, [{ action: 'link', paths: ['dir:/Scans'] }])

  const warnings = placementWarnings(listPlacements([mirror, other, dated], [back, unrelated]))
  assert.deepEqual([...warnings.keys()].sort(), ['policy:acct', 'policy:other', 'rule:back'])
  assert.match(warnings.get('rule:back')[0], /feeds this one back/)
  assert.match(warnings.get('policy:other')[0], /stores into workspace:home\/Accounting too/)
  assert.equal(warnings.get('policy:acct').length, 2)

  assert.equal(placementWarnings(listPlacements([mirror], [{ ...back, enabled: false }])).size, 0)
})

test('filing a backend folder keeps literal names and can bring its sub-folders', () => {
  const rule = buildLinkPlacementRule('p1', 'backends:/workspace/home/Work/Acme org/Accounting', ['ctx:/Work/Acme, org/Accounting', 'dir:/Accounts/Acme org', 'ctx:/Work/Acme, org/Accounting'], true)
  assert.deepEqual(rule.when, { event: ['document.inserted', 'document.updated', 'document.linked'], path: 'backends:/workspace/home/Work/Acme org/Accounting' })
  assert.equal(rule.cascade, true)
  assert.deepEqual(rule.then, [
    { action: 'link', paths: ['ctx:/Work/Acme, org/Accounting'], recursive: true },
    { action: 'link', paths: ['dir:/Accounts/Acme org'], recursive: true },
  ])
  assert.equal(rule.description, 'workspace:home/Work/Acme org/Accounting → Context /Work/Acme, org/Accounting, Directory /Accounts/Acme org')

  const flat = buildLinkPlacementRule('p2', 'backends:/s3/bucket/reports', ['dir:/reports'])
  assert.deepEqual([flat.when.path, flat.when.pathExact], [undefined, 'backends:/s3/bucket/reports'])
  assert.deepEqual(flat.then, [{ action: 'link', paths: ['dir:/reports'] }])
  assert.deepEqual([placementOfRule(rule).kind, placementOfRule(flat).details], ['backend-virtual', ['this folder only']])
})

test('a context folder is filed on its own, a directory folder can bring its sub-folders', () => {
  const context = buildLinkPlacementRule('p3', 'ctx:/Travel/Barcelona', ['dir:/Trips/2026'])
  assert.deepEqual(context.when, { event: ['document.inserted', 'document.linked'], pathExact: 'ctx:/Travel/Barcelona' })
  assert.equal(context.cascade, undefined)
  assert.deepEqual(context.then, [{ action: 'link', paths: ['dir:/Trips/2026'] }])
  assert.equal(placementOfRule(context).kind, 'virtual-virtual')
  assert.throws(() => buildLinkPlacementRule('x', 'ctx:/Travel', ['dir:/Trips'], true), /context folder is filed on its own/)

  const directory = buildLinkPlacementRule('p4', 'dir:/Trips', ['dir:/Archive/Trips', 'ctx:/Travel'], true)
  assert.deepEqual(directory.when, { event: ['document.inserted', 'document.linked'], path: 'dir:/Trips' })
  assert.equal(directory.cascade, undefined)
  assert.deepEqual(directory.then, [
    { action: 'link', paths: ['dir:/Archive/Trips'], recursive: true },
    { action: 'link', paths: ['ctx:/Travel'], recursive: true },
  ])
  assert.deepEqual([placementOfRule(directory).kind, placementOfRule(directory).details], ['virtual-virtual', ['with sub-folders']])
  assert.deepEqual(buildLinkPlacementRule('p5', 'dir:/Trips', ['dir:/Trips/Best']).when.pathExact, 'dir:/Trips')
  assert.throws(() => buildLinkPlacementRule('x', 'dir:/Trips', ['dir:/Trips/Best'], true), /cannot be inside the source folder/)
  // A folder that only shares the start of the name is another folder.
  assert.equal(buildLinkPlacementRule('p6', 'dir:/Trips', ['dir:/Trips 2026'], true).when.path, 'dir:/Trips')

  assert.deepEqual(['backends:/workspace/home/Scans', 'dir:/Trips', 'ctx:/Travel', 'albums:/2026'].map(selector => holdsSubfolders(endOfSelector(selector))), [true, true, false, null])
  assert.deepEqual(['directory', 'context'].map(type => holdsSubfolders(endOfSelector('albums:/2026'), type)), [true, false])

  assert.throws(() => buildLinkPlacementRule('x', 'ctx:/a', []), /at least one destination/)
  assert.throws(() => buildLinkPlacementRule('x', 'ctx:/a', ['ctx:/a']), /same folder/)
  assert.throws(() => buildLinkPlacementRule('x', 'ctx:/a', ['backends:/workspace/home']), /context or directory/)
  assert.throws(() => buildLinkPlacementRule('x', 'ctx:/a', ['ctx:/{{doc.id}}']), /\{\{/)
  assert.throws(() => buildLinkPlacementRule('x', '/a', ['ctx:/b']), /source folder/)
})

test('a hand-written rule that files a folder with its sub-folders below itself is called out', () => {
  const nested = rule('nest', { path: 'dir:/Trips' }, [{ action: 'link', paths: ['dir:/Trips/Best'], recursive: true }])
  const flat = rule('flat', { path: 'dir:/Notes' }, [{ action: 'link', paths: ['dir:/Notes/All'] }])
  const warnings = placementWarnings(listPlacements([], [nested, flat]))
  assert.match(warnings.get('rule:nest')[0], /Files into Directory \/Trips\/Best, a sub-folder of its own source/)
  assert.equal(warnings.get('rule:flat'), undefined)
})

test('a rule and a policy that store into the same backend folder are told apart from the driver prefix', () => {
  const rule = { id: 'copy-photos', enabled: true, when: { event: 'document.inserted', path: 'backends:/workspace/home/Photos' }, then: [{ action: 'store', to: 'file:NAS-documents', folder: 'Photos' }] }
  const policy = { id: 'p1', kind: 'mirror', enabled: true, path: 'ctx:/Trips', recursive: true, targets: [{ backend: 'NAS-documents', folder: 'Photos', recursive: true, recreateDirectories: false }] }
  const placements = listPlacements([policy], [rule])
  assert.equal(describeEnd(placementOfRule(rule).to[0]), 'NAS-documents/Photos')
  assert.equal(placementOfRule(rule).kind, 'backend-backend')
  assert.match(placementWarnings(placements).get('rule:copy-photos')[0], /stores into NAS-documents\/Photos too/)
  assert.equal(describeEnd(placementOfRule({ ...rule, then: [{ action: 'store', to: 'workspace:home', folder: 'Photos' }] }).to[0]), 'workspace:home/Photos')
})
