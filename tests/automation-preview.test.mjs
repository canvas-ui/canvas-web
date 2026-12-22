import test from 'node:test'
import assert from 'node:assert/strict'
import { downloadSummary, previewSelection } from '../src/lib/automation-preview.ts'

const rule = { when: { path: 'ctx:/Hudba' }, then: [{ action: 'download', to: 'workspace:home', folder: 'Hudba' }] }
const row = { docId: 9, title: 'Track', folders: ['context:/Hudba/Jazz', 'directory:/Favorites'] }

test('a preview distinguishes disk, matching subfolders and every virtual filing', () => {
  assert.deepEqual(downloadSummary(rule, row), { storage: 'workspace:home/Hudba', filing: 'Context /Hudba/Jazz, Directory /Favorites' })
  const mirror = { ...rule, then: [{ ...rule.then[0], recursive: true, insert: ['ctx:/Collection'] }] }
  assert.deepEqual(downloadSummary(mirror, row), { storage: 'workspace:home/Hudba/Jazz', filing: 'Context /Collection' })
})

test('a real run is limited to displayed IDs and unavailable actions cannot run', () => {
  const page = { results: [row, { ...row, docId: 22 }], issues: [], nextOffset: 500, total: 3000 }
  assert.deepEqual(previewSelection(page, 'none', 9), [])
  assert.deepEqual(previewSelection(page, 'one', 22), [22])
  assert.deepEqual(previewSelection(page, 'one', 10), [])
  assert.deepEqual(previewSelection(page, 'all', 9), [9, 22])
  assert.deepEqual(previewSelection({ ...page, issues: [{ blocking: true }] }, 'all', 9), [])
  assert.deepEqual(previewSelection({ ...page, futureOnly: true }, 'all', 9), [])
})
