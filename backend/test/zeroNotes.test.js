const { test } = require('node:test')
const assert = require('node:assert/strict')
const { buildTopicHistory, filterLiveMasteries } = require('../utils/gapsHistory')
const { isNoteDeleted, annotateNoteDeleted } = require('../utils/noteState')

const result = (noteId, topic) => ({
  completedAt: new Date('2026-12-01T10:00:00Z'),
  topicScores: [{ topic, correct: 0, total: 1 }],
  quizId: { _id: `q-${topic}`, noteId, questions: [] },
})

test('zero notes: every topic incl null-note custom quiz topics is not live', () => {
  const { topicNoteIdsMap } = buildTopicHistory([
    result('deleted-a', 'Types of Web'),
    result(null, 'Custom Topic'),
    result(undefined, 'Legacy Topic'),
  ])
  const masteries = [
    { topic: 'Types of Web' }, { topic: 'Custom Topic' }, { topic: 'Legacy Topic' },
  ]
  assert.deepEqual(filterLiveMasteries(masteries, topicNoteIdsMap, new Set()), [])
})

test('history rows keep title but are labelled note deleted at zero notes', () => {
  const rows = annotateNoteDeleted(
    [{ noteId: 'gone', noteTitle: 'thermax_final_last' }, { noteId: null, noteTitle: null }],
    new Set()
  )
  assert.equal(rows[0].noteDeleted, true)
  assert.equal(rows[0].noteTitle, 'thermax_final_last')
  assert.equal(rows[1].noteDeleted, false)
  assert.equal(isNoteDeleted('kept', new Set(['kept'])), false)
})
