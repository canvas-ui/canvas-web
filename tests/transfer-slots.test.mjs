import test from 'node:test'
import assert from 'node:assert/strict'
import { createTransferSlots } from '../src/lib/transfer-slots.ts'

const settled = async (promise) => {
  let done = false
  promise.then(() => { done = true }, () => { done = true })
  await new Promise(resolve => setTimeout(resolve, 0))
  return done
}

test('a small file starts while the large lane is full', async () => {
  const slots = createTransferSlots({ small: 1, large: 1 })
  await slots.acquire('large')
  const secondLarge = slots.acquire('large')
  assert.equal(await settled(secondLarge), false)
  assert.equal(await settled(slots.acquire('small')), true)
})

test('a released slot goes to the oldest waiter of its lane', async () => {
  const slots = createTransferSlots({ small: 1, large: 1 })
  const release = await slots.acquire('small')
  const order = []
  const first = slots.acquire('small').then(r => { order.push('first'); return r })
  const second = slots.acquire('small').then(r => { order.push('second'); return r })
  release()
  release() // a second release must not free another slot
  ;(await first)()
  await second
  assert.deepEqual(order, ['first', 'second'])
})

test('aborting a waiter removes it from the queue', async () => {
  const slots = createTransferSlots({ small: 1, large: 1 })
  const release = await slots.acquire('small')
  const abort = new AbortController()
  const cancelled = slots.acquire('small', abort.signal)
  const next = slots.acquire('small')
  abort.abort()
  await assert.rejects(cancelled, { name: 'AbortError' })
  release()
  assert.equal(await settled(next), true)
  await assert.rejects(slots.acquire('small', abort.signal), { name: 'AbortError' })
})
