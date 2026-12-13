const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const Module = require('node:module')

// Stubs installed before interviewService is required, so tests can prove
// invalid input is rejected before any AI call or session creation.
const calls = { ai: 0, create: [] }
const origLoad = Module._load
Module._load = function (request, ...rest) {
  if (request.endsWith('ai/geminiService')) {
    return {
      generateWithFallback: async () => {
        calls.ai++
        return {
          text: JSON.stringify([
            { question: 'Q1?', modelAnswer: 'A1', category: 'Technical', difficulty: 'Easy' },
          ]),
        }
      },
    }
  }
  if (request.endsWith('models/InterviewSession')) {
    return {
      create: async (doc) => {
        calls.create.push(doc)
        return { ...doc, _id: 'session1', qas: doc.qas, toObject() { return { ...doc, _id: 'session1' } } }
      },
    }
  }
  return origLoad.call(this, request, ...rest)
}

const interviewService = require('../services/interviewService')
const { buildTopicHistory, historyPoints } = require('../utils/gapsHistory')

test('experience level normalizes case and whitespace to backend enum', () => {
  assert.strictEqual(interviewService.normalizeExperienceLevel('Entry'), 'entry')
  assert.strictEqual(interviewService.normalizeExperienceLevel(' MID '), 'mid')
  assert.strictEqual(interviewService.normalizeExperienceLevel('Senior'), 'senior')
  assert.strictEqual(interviewService.normalizeExperienceLevel('entry'), 'entry')
  assert.strictEqual(interviewService.normalizeExperienceLevel(undefined), 'entry')
  assert.strictEqual(interviewService.normalizeExperienceLevel(''), 'entry')
})

test('invalid experience level is rejected, not passed through', () => {
  for (const bad of ['expert', 'entry-level', 3, {}, ['mid']]) {
    assert.strictEqual(interviewService.normalizeExperienceLevel(bad), null, String(bad))
    assert.throws(
      () => interviewService.validateSetupInput({ role: 'Dev', experienceLevel: bad }),
      (e) => e.statusCode === 400 && /Experience level must be one of/.test(e.message)
    )
  }
})

test('setup input validation rejects bad role/count/specialization with 400', () => {
  for (const data of [
    { role: '  ', experienceLevel: 'mid' },
    { role: 42, experienceLevel: 'mid' },
    { role: 'Dev', experienceLevel: 'mid', count: 'lots' },
    { role: 'Dev', experienceLevel: 'mid', specialization: { x: 1 } },
  ]) {
    assert.throws(() => interviewService.validateSetupInput(data), (e) => e.statusCode === 400)
  }
  const ok = interviewService.validateSetupInput(
    { role: ' Dev ', experienceLevel: 'Entry', count: 99 })
  assert.deepStrictEqual(ok, {
    role: 'Dev', experienceLevel: 'entry', specialization: 'General', count: 20, jobDescription: '',
  })
})

test('setup with invalid level fails before AI call and session creation', async () => {
  const aiBefore = calls.ai
  const createBefore = calls.create.length
  await assert.rejects(
    () => interviewService.setupInterview('u1', { role: 'Dev', experienceLevel: 'Expert' }),
    (e) => e.statusCode === 400
  )
  assert.strictEqual(calls.ai, aiBefore)
  assert.strictEqual(calls.create.length, createBefore)
})

test('setup with frontend-style Entry level stores lowercase entry', async () => {
  const session = await interviewService.setupInterview(
    'u1', { role: 'Dev', experienceLevel: 'Entry', count: 5 })
  assert.strictEqual(calls.create[calls.create.length - 1].experienceLevel, 'entry')
  assert.strictEqual(session.experienceLevel, 'entry')
})

test('frontend experience level values match the backend contract', async () => {
  const url = pathToFileURL(path.join(__dirname, '../../frontend/src/constants/enums.js'))
  const { EXPERIENCE_LEVEL } = await import(url.href)
  assert.deepStrictEqual(
    Object.values(EXPERIENCE_LEVEL).sort(),
    [...interviewService.EXPERIENCE_LEVELS].sort()
  )
})

test('gaps history uses stored topicScores, not stripped correctIndex', () => {
  const results = [
    {
      completedAt: new Date('2026-12-01T10:00:00Z'),
      quizId: { _id: 'quiz1', noteId: 'note1', questions: [{ topic: 'Math' }] },
      answers: [1],
      topicScores: [{ topic: 'Math', correct: 3, total: 4 }],
    },
    {
      completedAt: new Date('2026-12-01T18:00:00Z'),
      quizId: { _id: 'quiz2', noteId: 'note1', questions: [{ topic: 'Math' }] },
      answers: [0],
      topicScores: [{ topic: 'Math', correct: 1, total: 4 }],
    },
    {
      completedAt: new Date('2026-12-03T10:00:00Z'),
      quizId: { _id: 'quiz3', noteId: 'note1', questions: [{ topic: 'Math' }] },
      answers: [1],
      topicScores: [{ topic: 'Math', correct: 4, total: 4 }],
    },
  ]
  const { topicPerformanceMap, topicQuizzesMap, topicNoteMap } = buildTopicHistory(results)
  // Same-day results aggregate: (3+1)/(4+4) = 50%, then 100%. Never 0%.
  assert.deepStrictEqual(historyPoints(topicPerformanceMap.Math), [
    { date: '2026-12-01', score: 50 },
    { date: '2026-12-03', score: 100 },
  ])
  assert.strictEqual(topicQuizzesMap.Math.size, 3)
  assert.strictEqual(topicNoteMap.Math, 'note1')
})

test('gaps history legacy fallback recomputes from correctIndex', () => {
  const results = [{
    completedAt: new Date('2026-12-02T10:00:00Z'),
    quizId: {
      _id: 'quiz1', noteId: 'note1',
      questions: [
        { topic: 'Bio', correctIndex: 1 },
        { topic: 'Bio', correctIndex: 0 },
        { correctIndex: 2 },
      ],
    },
    answers: [1, 1, 2],
    topicScores: [],
  }]
  const { topicPerformanceMap } = buildTopicHistory(results)
  assert.deepStrictEqual(historyPoints(topicPerformanceMap.Bio), [
    { date: '2026-12-02', score: 50 },
  ])
  // Untagged questions use the same name quizService stores in mastery.
  assert.deepStrictEqual(historyPoints(topicPerformanceMap['General Core']), [
    { date: '2026-12-02', score: 100 },
  ])
})

test('gaps history ignores empty and malformed results', () => {
  const { topicPerformanceMap } = buildTopicHistory([
    null,
    { completedAt: new Date(), quizId: null, topicScores: [{ topic: 'X', correct: 0, total: 0 }] },
    { quizId: { _id: 'q' }, topicScores: [{ topic: 'X', correct: 1, total: 1 }] },
  ])
  assert.deepStrictEqual(topicPerformanceMap, Object.create(null))
  assert.deepStrictEqual(historyPoints(undefined), [])
})
