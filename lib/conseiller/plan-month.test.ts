import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planMonthFigures } from './plan-month.ts'

const rules = { activeMinSales: 1, stepSales: 3 }
const sale = (robots: number, paid = true, exempt = false) => ({ robots, paid, exempt })

test('a month without a sale is inactive', () => {
  assert.deepEqual(planMonthFigures([], rules), {
    sold: 0,
    unpaid: 0,
    toActive: 1,
    stepsReached: 0,
    stepsPaid: 0,
    toNextStep: 3,
  })
})

test('a step is reached on invoiced sales, but only paid once they are', () => {
  const month = planMonthFigures([sale(2), sale(1, false), sale(1)], rules)
  assert.deepEqual(
    [
      month.sold,
      month.unpaid,
      month.toActive,
      month.stepsReached,
      month.stepsPaid,
      month.toNextStep,
    ],
    [4, 1, 0, 1, 1, 2],
  )
  assert.equal(planMonthFigures([sale(2), sale(1, false)], rules).stepsPaid, 0)
})

test('right on a step, the next one is a full step away', () => {
  assert.equal(planMonthFigures([sale(6)], rules).toNextStep, 3)
})

test('an exempt sale makes active but earns nothing', () => {
  const month = planMonthFigures([sale(1, true, true)], rules)
  assert.deepEqual([month.sold, month.toActive], [0, 0])
})
