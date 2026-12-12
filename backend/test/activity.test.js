const { test } = require('node:test')
const assert = require('node:assert/strict')
const { lastSevenDays } = require('../utils/activity')

test('lastSevenDays reflects only recorded activity days', () => {
  const now = new Date('2026-12-12T10:00:00Z')
  const days = lastSevenDays(['2026-12-12', '2026-12-10', '2026-11-01'], now)
  assert.equal(days.length, 7)
  assert.deepEqual(days.map((d) => d.date), [
    '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09',
    '2026-12-10', '2026-12-11', '2026-12-12',
  ])
  assert.deepEqual(days.map((d) => d.active),
    [false, false, false, false, true, false, true])
})

test('lastSevenDays with no history is all inactive, today included', () => {
  const days = lastSevenDays(undefined, new Date('2026-12-12T10:00:00Z'))
  assert.ok(days.every((d) => d.active === false))
})
