import test from 'node:test'
import assert from 'node:assert/strict'
import { emailSender } from '../src/lib/email-sender.ts'

test('sender formats yield a display name, initials and only the domain for icons', () => {
  const party = { name: 'Ada Lovelace', address: 'ada+work@News.Example.com' }
  for (const from of [party, [party], '"Ada Lovelace" <ada+work@News.Example.com>']) {
    assert.deepEqual(emailSender(from), { address: party.address, label: party.name, initials: 'AL', domain: 'news.example.com' })
  }
})

test('malformed, local and missing addresses have no favicon lookup', () => {
  for (const from of [null, [], 'a@localhost', 'a@host.local', 'a@127.0.0.1', 'a@host.com/path', 'a@b@host.com']) {
    assert.equal(emailSender(from).domain, null)
  }
})
