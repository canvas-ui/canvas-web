import test from 'node:test'
import assert from 'node:assert/strict'
import { replaceWorkspaceGroup, workspaceGroups } from '../src/lib/workspace-groups.ts'

const items = [
  { id: 'B', workspaceActive: false },
  { id: 'C', workspaceActive: true },
  { id: 'A', workspaceActive: false },
  { id: 'D', workspaceActive: true },
]

test('M0 keeps the existing order within each workspace status', () => {
  const { active, inactive } = workspaceGroups(items)
  assert.deepEqual(active, [items[1], items[3]])
  assert.deepEqual(inactive, [items[0], items[2]])
  assert.deepEqual(workspaceGroups([{ id: 'unknown' }]).inactive, [])
  assert.deepEqual(workspaceGroups(inactive).active, [])
  assert.deepEqual(workspaceGroups([]), { active: [], inactive: [] })
})

test('dragging within a section keeps the other section in its original slots', () => {
  const { active, inactive } = workspaceGroups(items)
  const order = rows => rows.map(item => item.id).join('')
  assert.equal(order(replaceWorkspaceGroup(items, true, active.reverse())), 'BDAC')
  assert.equal(order(replaceWorkspaceGroup(items, false, inactive.reverse())), 'ACBD')
  assert.equal(order(items), 'BCAD')
})
