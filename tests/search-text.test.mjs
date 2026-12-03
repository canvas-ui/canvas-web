import test from 'node:test'
import assert from 'node:assert/strict'
import { findFolded, foldSearchText, matchesSearch } from '../src/lib/search-text.ts'

const NFD = (text) => text.normalize('NFD')

test('folding drops case and accents, composed or decomposed', () => {
  assert.equal(foldSearchText('Nákup'), 'nakup')
  assert.equal(foldSearchText(NFD('Nákup')), 'nakup')
  assert.equal(foldSearchText('Łódź Straße'), 'lodz strasse')
})

test('matchesSearch needs every query word in some field', () => {
  assert.equal(matchesSearch('nakup', '/foo/bar/baz/Nákup'), true)
  assert.equal(matchesSearch('baz/NAKUP', NFD('/foo/bar/baz/Nákup')), true)
  assert.equal(matchesSearch('nákup', 'Nakup'), true)
  assert.equal(matchesSearch('bar nakup', '/foo/bar', null, 'Nákup'), true)
  assert.equal(matchesSearch('bar predaj', '/foo/bar', 'Nákup'), false)
  assert.equal(matchesSearch('  ', 'anything'), true)
  assert.equal(matchesSearch('x', undefined, null), false)
})

test('findFolded returns the range of the original text', () => {
  const text = 'Zoznam: Nákup'
  const [start, end] = findFolded(text, 'nakup')
  assert.equal(text.slice(start, end), 'Nákup')
  const decomposed = NFD('Velký Nákup')
  const [s, e] = findFolded(decomposed, 'NAKUP')
  assert.equal(decomposed.slice(s, e), NFD('Nákup'))
  assert.equal(findFolded('Nákup', 'nakupy'), null)
  assert.equal(findFolded('Nákup', ' '), null)
})
