import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tallyPlanAwards } from './plan-awards.ts'

test('team sales count Thermomix, not bonuses or accessories', () => {
  const order = (...items: [string, number][]) => ({
    order_items: items.map(([sku, quantity]) => ({ sku, quantity })),
  })
  const awards = tallyPlanAwards(
    [
      { advisor_id: 'a', kind: 'equipe', orders: order(['TM', 2], ['ACC', 5]) },
      { advisor_id: 'a', kind: 'equipe', orders: order(['TM', 1]) },
      { advisor_id: 'a', kind: 'promote_out', orders: null },
      { advisor_id: 'b', kind: 'promote_out', orders: null },
    ],
    new Set(['TM']),
  )
  assert.deepEqual(awards.get('a'), { teamRobots: 3, promoteOuts: 1 })
  assert.deepEqual(awards.get('b'), { teamRobots: 0, promoteOuts: 1 })
  assert.equal(awards.get('c'), undefined)
})
