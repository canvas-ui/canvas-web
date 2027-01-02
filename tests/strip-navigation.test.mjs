import test from 'node:test'
import assert from 'node:assert/strict'
import { openEntry } from '../src/components/shell/strip/open-entry.ts'

const mail = id => ({ kind: 'document', workspaceId: 'mail', document: { id } })
const first = { ...mail(1), id: 'first' }
const second = { ...mail(2), id: 'second' }

test('reopening a message from the mailbox puts the mailbox immediately to its left', () => {
  const entries = [second, first]
  const next = openEntry(entries, 'main', mail(1), true)
  assert.equal(next.focus, first.id)
  assert.deepEqual(next.entries, [first, second])
  assert.deepEqual(entries, [second, first])
  assert.equal(openEntry(entries, 'main', mail(1), false).entries, entries)
})

test('following a relation preserves the originating document and its own previous panel', () => {
  const next = openEntry([first, second], second.id, mail(1), true, () => 'related')
  assert.equal(next.focus, 'related')
  assert.deepEqual(next.entries.map(e => e.id), ['first', 'second', 'related'])
  assert.equal(openEntry(next.entries, second.id, mail(1), true).entries, next.entries)
})

test('an identically numbered message from another workspace has its own panel', () => {
  const next = openEntry([first], 'main', { ...mail(1), workspaceId: 'other' }, true, () => 'other')
  assert.equal(next.focus, 'other')
  assert.equal(next.entries[0].workspaceId, 'other')
})
