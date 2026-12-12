const { test } = require('node:test')
const assert = require('node:assert/strict')
const { buildReviewQueue, intervalDaysFor } = require('../utils/reviewQueue')

const now = new Date('2026-12-12T10:00:00Z')

test('intervals shorten for weaker mastery', () => {
  assert.equal(intervalDaysFor(20), 1)
  assert.equal(intervalDaysFor(50), 2)
  assert.equal(intervalDaysFor(70), 4)
  assert.equal(intervalDaysFor(90), 7)
})

test('queue includes only due topics, weakest overdue first, with reasons', () => {
  const queue = buildReviewQueue([
    { name: 'Fresh strong', mastery: 90, attempts: 10, correct: 9, lastAttemptAt: '2026-12-11T09:00:00Z', lastScore: 90 },
    { name: 'Weak recent', mastery: 30, attempts: 10, correct: 3, lastAttemptAt: '2026-12-11T09:00:00Z', lastScore: 20 },
    { name: 'Weak stale', mastery: 45, attempts: 8, correct: 4, lastAttemptAt: '2026-12-05T09:00:00Z', lastScore: 50, noteId: 'n1' },
    { name: 'No attempts', mastery: 0, attempts: 0, correct: 0, lastAttemptAt: '2026-12-01T09:00:00Z' },
  ], now)
  assert.deepEqual(queue.map((q) => q.topic), ['Weak stale', 'Weak recent'])
  assert.equal(queue[0].noteId, 'n1')
  assert.ok(queue[0].reasons.some((r) => r.includes('7 days ago')))
  assert.ok(queue[1].reasons.some((r) => r.includes('Last score')))
})
