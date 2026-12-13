const { test } = require('node:test')
const assert = require('node:assert/strict')
const {
  buildTopicHistory,
  liveNoteIdForTopic,
  filterLiveMasteries,
} = require('../utils/gapsHistory')

const result = (noteId, topic, correct = 0, total = 2) => ({
  completedAt: new Date('2026-12-01T10:00:00Z'),
  topicScores: [{ topic, correct, total }],
  quizId: { _id: `quiz-${noteId}-${topic}`, noteId, questions: [] },
})

test('topic measured only from a deleted note is not live', () => {
  const { topicNoteIdsMap } = buildTopicHistory([
    result('deleted-note', 'Types of Web'),
    result('kept-note', 'Routing'),
  ])
  const existing = new Set(['kept-note'])
  assert.equal(liveNoteIdForTopic('Types of Web', topicNoteIdsMap, existing), null)
  assert.equal(liveNoteIdForTopic('Routing', topicNoteIdsMap, existing), 'kept-note')

  const masteries = [
    { topic: 'Types of Web', masteryScore: 0 },
    { topic: 'Routing', masteryScore: 50 },
  ]
  assert.deepEqual(
    filterLiveMasteries(masteries, topicNoteIdsMap, existing).map((m) => m.topic),
    ['Routing']
  )
})

test('topic measured from two notes stays live while one note exists', () => {
  const { topicNoteIdsMap } = buildTopicHistory([
    result('deleted-note', 'Shared Topic'),
    result('kept-note', 'Shared Topic', 1),
  ])
  assert.deepEqual(topicNoteIdsMap['Shared Topic'], ['deleted-note', 'kept-note'])
  assert.equal(
    liveNoteIdForTopic('Shared Topic', topicNoteIdsMap, new Set(['kept-note'])),
    'kept-note'
  )
})

test('topic with no recorded source note is not live', () => {
  assert.equal(liveNoteIdForTopic('Orphan', {}, new Set(['kept-note'])), null)
  assert.deepEqual(
    filterLiveMasteries([{ topic: 'Orphan' }], {}, new Set(['kept-note'])),
    []
  )
})

test('all notes deleted means no live topics at all', () => {
  const { topicNoteIdsMap } = buildTopicHistory([
    result('note-a', 'Types of Change'),
    result('note-b', 'Types of Web'),
  ])
  const masteries = [{ topic: 'Types of Change' }, { topic: 'Types of Web' }]
  assert.deepEqual(filterLiveMasteries(masteries, topicNoteIdsMap, new Set()), [])
})
