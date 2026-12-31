import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  currentPrice,
  daysLeft,
  earningProgramPrices,
  earningProgramStage,
} from './earning-program.ts'

test("prices match the client's Earning Program table", () => {
  assert.deepEqual(earningProgramPrices(5800, 6), [4833, 3867, 2900, 1933, 967, 0])
})

test('the last sale always makes the Thermomix free', () => {
  assert.equal(earningProgramPrices(5799, 7).at(-1), 0)
  assert.deepEqual(earningProgramPrices(5800, 1), [0])
})

test('the current price follows the sales', () => {
  assert.equal(currentPrice(5800, 6, 0), 5800)
  assert.equal(currentPrice(5800, 6, 4), 1933)
  assert.equal(currentPrice(5800, 6, 7), 0)
})

test('the last day still counts', () => {
  assert.equal(daysLeft('2027-05-02', '2027-05-02'), 1)
  assert.equal(daysLeft('2027-05-02', '2027-05-03'), 0)
  assert.equal(daysLeft('2027-05-02', '2027-02-01'), 91)
})

test('stages of the program', () => {
  const program = { startedOn: '2027-02-01', lastDay: '2027-05-02', sold: 3, goal: 6 }
  assert.equal(earningProgramStage({ ...program, startedOn: null }, '2027-02-01'), 'attente')
  assert.equal(earningProgramStage(program, '2027-05-02'), 'en_cours')
  assert.equal(earningProgramStage(program, '2027-05-03'), 'termine')
  assert.equal(earningProgramStage({ ...program, sold: 6 }, '2027-06-01'), 'objectif')
})
