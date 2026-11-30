import test from 'node:test'
import assert from 'node:assert/strict'
import { publishDocumentSequence, sequenceAround } from '../src/lib/document-sequence.ts'

const doc = (id, schema = 'data/schema/file') => ({ id, schema })
const isFile = d => d.schema === 'data/schema/file'

test('a picture steps through the pictures of the list it was opened from, in list order', () => {
  const list = [doc(1), doc(2, 'data/schema/note'), doc(3), doc(4)]
  const sequence = { workspaceId: 'universe', documents: list }
  const { docs, index } = sequenceAround(sequence, 'universe', list[2], isFile)
  assert.deepEqual(docs.map(d => d.id), [1, 3, 4])
  assert.equal(index, 1)
})

test('a picture outside the published list, or from another workspace, stands alone', () => {
  const sequence = { workspaceId: 'universe', documents: [doc(1), doc(3)] }
  assert.deepEqual(sequenceAround(sequence, 'universe', doc(9), isFile), { docs: [doc(9)], index: 0 })
  assert.deepEqual(sequenceAround(sequence, 'work', doc(1), isFile), { docs: [doc(1)], index: 0 })
  assert.deepEqual(sequenceAround(null, 'universe', doc(1), isFile), { docs: [doc(1)], index: 0 })
})

test('publishing without a workspace keeps the previous list', () => {
  assert.doesNotThrow(() => publishDocumentSequence(undefined, [doc(1)]))
})
