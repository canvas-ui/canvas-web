import test from 'node:test'
import assert from 'node:assert/strict'
import { describeActor, describePlace, describeRunAction, describeTransaction, describeTrigger, summarizeRun } from '../src/lib/activity.ts'

const rule = { id: 'scans', description: 'Scans to receipts', when: { event: 'document.inserted', path: 'backends:/workspace/home/Scans' }, then: [
  { action: 'link', paths: ['dir:/Archive/Receipts'], recursive: true },
  { action: 'tag', tags: ['invoice'] },
  { action: 'store', to: 'nas', folder: 'Receipts', mode: 'move' },
] }
const rules = new Map([[rule.id, rule]])
const run = (extra) => ({ runId: 'r', ts: '2026-12-02T10:00:00Z', trigger: 'event', event: 'document.inserted', eventId: 'e', origin: 'user', depth: 0, batch: false, handlerType: 'rule', handler: 'scans', docIds: [7], durationMs: 3, status: 'ok', ...extra })

test('places read as a person names them', () => {
  assert.equal(describePlace('dir:/Archive/Receipts/2026'), 'Directory /Archive/Receipts/2026')
  assert.equal(describePlace('ctx:/Travel'), 'Context /Travel')
  assert.equal(describePlace('backends:/workspace/home/Scans'), 'workspace:home/Scans')
  assert.equal(describePlace('stored://workspace:home/Scans/invoice%200042.txt'), 'workspace:home/Scans/invoice 0042.txt')
  assert.equal(describePlace('stored://nas/a/100%.pdf'), 'nas/a/100%.pdf')
})

test('a rule run says what each step did and where it landed', () => {
  const summary = summarizeRun(run({ actions: [
    { action: 'link', status: 'ok', targets: ['dir:/Archive/Receipts/Invoices'] },
    { action: 'tag', status: 'ok' },
    { action: 'store', status: 'ok', targets: ['stored://nas/Receipts/a.pdf'] },
  ] }), rules)
  assert.equal(summary.handler, 'Scans to receipts')
  assert.deepEqual(summary.steps.map(step => step.text), ['Filed into Directory /Archive/Receipts/Invoices', 'Tagged invoice', 'Moved to nas/Receipts/a.pdf'])
})

test('failures, skips and runs of a rule that is gone stay readable', () => {
  assert.equal(describeRunAction({ action: 'store', status: 'error', error: 'backend offline' }), 'Store it on a backend: failed, backend offline')
  assert.equal(describeRunAction({ action: 'store', status: 'skipped', error: 'No transferable file content' }), 'Store it on a backend: skipped, No transferable file content')
  // Without targets the rule's own destination is the best there is.
  assert.equal(describeRunAction({ action: 'link', status: 'ok' }, rule.then[0]), 'Filed into Directory /Archive/Receipts')

  const gone = summarizeRun(run({ handler: 'deleted-rule', actions: [{ action: 'link', status: 'ok', targets: ['ctx:/a'] }] }), rules)
  assert.deepEqual([gone.handler, gone.steps[0].text], ['deleted-rule', 'Filed into Context /a'])

  assert.equal(summarizeRun(run({ status: 'skipped', skipReason: 'cascade' }), rules).steps[0].text, 'Skipped: the change was made by automation, and this one only reacts to people')
  assert.equal(summarizeRun(run({ handlerType: 'hook', handler: 'document.inserted/sort.js', status: 'error', error: 'kaboom' }), rules).steps[0].text, 'Failed: kaboom')
  assert.equal(describeTrigger(run({ trigger: 'backfill' })), 'applied to existing documents')
  assert.equal(describeTrigger(run({})), null)
})

test('transaction entries say what happened, where and by whom', () => {
  const entry = (extra) => ({ ts: 't', op: 'link', by: 'user:owner', ...extra })
  assert.deepEqual(describeTransaction(entry({ paths: ['dir:/Archive'] })), { what: 'Filed', where: 'Directory /Archive' })
  assert.deepEqual(describeTransaction(entry({ paths: ['ctx:/inbox'], features: ['invoice'] })), { what: 'Tagged invoice', where: 'Context /inbox' })
  assert.deepEqual(describeTransaction(entry({ op: 'move', moved: { from: [], to: ['stored://workspace:home/Scans/a.txt'] } })), { what: 'Stored', where: 'workspace:home/Scans/a.txt' })
  assert.deepEqual(describeTransaction(entry({ op: 'move', moved: { from: ['stored://workspace:data/x'], to: ['stored://nas/x.pdf'] } })), { what: 'Moved', where: 'workspace:data/x → nas/x.pdf' })
  assert.deepEqual(describeTransaction(entry({ op: 'tree.path.inserted', paths: ['dir:/Reports/2026'] })), { what: 'Folder created', where: 'Directory /Reports/2026' })
  assert.deepEqual(describeTransaction(entry({ op: 'tree.path.moved', moved: { from: 'ctx:/a', to: 'ctx:/b' } })), { what: 'Folder moved', where: 'Context /a → Context /b' })

  assert.equal(describeActor(entry({ by: 'rule', handler: 'scans' }), rules), 'Rule “Scans to receipts”')
  assert.equal(describeActor(entry({ by: 'rule', handler: 'old' }), rules), 'Rule old')
  assert.equal(describeActor(entry({ by: 'hook', handler: 'document.inserted/sort.js' }), rules), 'Hook document.inserted/sort.js')
  assert.equal(describeActor(entry({ by: 'user:jane@corp.tld' }), rules), 'jane@corp.tld')
  assert.equal(describeActor(entry({}), rules), 'Owner')
  assert.equal(describeActor(entry({ by: 'agent:sorter' }), rules), 'Agent sorter')
  assert.equal(describeActor(entry({ by: 'system' }), rules), 'Sync')
})

test('download activity distinguishes saved, reused and unavailable downloads', () => {
  const challenge = 'yt-dlp exited with 1: ERROR: [youtube] 6JElrEbAcwY: Sign in to confirm you’re not a bot. Use --cookies'
  for (const error of [challenge, challenge.replace('’', "'")]) {
    const message = describeRunAction({ action: 'download', status: 'error', error })
    assert.match(message, /YouTube asked the workspace server to sign in/)
    assert.doesNotMatch(message, /cookies/)
  }
  assert.equal(describeRunAction({ action: 'download', status: 'ok', targets: ['stored://workspace:home/Hudba/song.mp4', 'context:/Hudba/Jazz'] }), 'Downloaded to workspace:home/Hudba/song.mp4, Context /Hudba/Jazz')
  assert.match(describeRunAction({ action: 'download', status: 'skipped', documentId: 3 }), /Reused/)
  assert.match(describeRunAction({ action: 'download', status: 'error', error: 'spawn yt-dlp ENOENT' }), /install yt-dlp/)
})
