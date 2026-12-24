import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sortByOrderNumber } from './order-sort.ts'

const order = (reference: string, day: string) => ({ reference, createdAt: `${day}T12:00:00Z` })
const refs = (orders: { reference: string }[]) => orders.map((item) => item.reference.slice(4))

test('numbered orders go highest first, whatever their dates', () => {
  const sorted = sortByOrderNumber([
    order('INO-260238', '2026-12-21'),
    order('INO-260239', '2026-12-21'),
    order('INO-250300', '2025-12-30'),
    order('INO-260237', '2026-12-22'),
    order('INO-270001', '2027-01-02'),
    order('INO-2610000', '2026-12-31'),
  ])
  assert.deepEqual(refs(sorted), ['270001', '2610000', '260239', '260238', '260237', '250300'])
})

test('orders with a drawn code are placed by date, none lost', () => {
  const sorted = sortByOrderNumber([
    order('INO-AAAAAA', '2026-12-01'),
    order('INO-260239', '2026-12-21'),
    order('INO-CKESFO', '2026-12-22'),
    order('INO-260238', '2026-12-10'),
    order('INO-B1B2B3', '2026-12-15'),
  ])
  assert.deepEqual(refs(sorted), ['CKESFO', '260239', 'B1B2B3', '260238', 'AAAAAA'])
})
