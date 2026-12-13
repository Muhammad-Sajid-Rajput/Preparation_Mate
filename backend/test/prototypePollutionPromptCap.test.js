const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

// P1 item 3 (prototype pollution via AI topic / note title keys) and
// P1 item 9 (chat prompt cap deleting the final user question).

const {
  buildTopicHistory,
  historyPoints,
  liveNoteIdForTopic,
  filterLiveMasteries,
} = require('../utils/gapsHistory')
const quizService = require('../services/quizService')
const plannerService = require('../services/plannerService')
const { capMessages, flattenMessagesForGemini } = require('../config/groq')
const { capPrompt, AI_MAX_PROMPT_CHARS } = require('../config/ai')

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8')

test('__proto__ and constructor topics do not pollute Object.prototype', () => {
  const results = ['__proto__', 'constructor', 'toString'].map((topic, i) => ({
    completedAt: new Date('2026-12-01T10:00:00Z'),
    quizId: { _id: `quiz${i}`, noteId: 'note1', questions: [{ topic }] },
    answers: [0],
    topicScores: [{ topic, correct: 1, total: 2 }],
  }))
  const { topicPerformanceMap, topicQuizzesMap, topicNoteMap, topicNoteIdsMap } =
    buildTopicHistory(results)

  // Nothing leaked onto the shared prototype.
  assert.strictEqual({}.total, undefined)
  assert.strictEqual({}.correct, undefined)
  assert.strictEqual(Object.prototype.total, undefined)

  // Each hostile name is an ordinary topic with its own history, so
  // /gaps/report and the review queue keep working for that user.
  for (const topic of ['__proto__', 'constructor', 'toString']) {
    assert.deepStrictEqual(historyPoints(topicPerformanceMap[topic]), [
      { date: '2026-12-01', score: 50 },
    ])
    assert.strictEqual(topicQuizzesMap[topic].size, 1)
    assert.strictEqual(topicNoteMap[topic], 'note1')
    assert.strictEqual(liveNoteIdForTopic(topic, topicNoteIdsMap, new Set(['note1'])), 'note1')
  }
  assert.deepStrictEqual(
    filterLiveMasteries(
      [{ topic: '__proto__' }, { topic: 'constructor' }],
      topicNoteIdsMap,
      new Set(['note1'])
    ).map((m) => m.topic),
    ['__proto__', 'constructor']
  )
  // A topic that was never recorded does not resolve through the chain.
  assert.strictEqual(liveNoteIdForTopic('__proto__', {}, new Set(['note1'])), null)
  assert.strictEqual(liveNoteIdForTopic('constructor', {}, new Set(['note1'])), null)
})

test('quiz topic scores treat __proto__ as an ordinary topic', () => {
  const scores = quizService.buildTopicScores(
    [
      { topic: '__proto__', correctIndex: 0 },
      { topic: '__proto__', correctIndex: 1 },
      { topic: 'constructor', correctIndex: 0 },
      { correctIndex: 2 },
    ],
    [0, 0, 0, 2]
  )
  assert.deepStrictEqual(scores, [
    { topic: '__proto__', correct: 1, total: 2 },
    { topic: 'constructor', correct: 1, total: 1 },
    { topic: 'General Core', correct: 1, total: 1 },
  ])
  assert.strictEqual({}.total, undefined)
  assert.strictEqual(Object.prototype.correct, undefined)
})

test('planner note title map resolves __proto__ to its own note id', () => {
  const map = plannerService._test.buildNoteTitleMap([
    { title: '__proto__', _id: 'note-proto' },
    { title: 'constructor', _id: 'note-ctor' },
    { title: 'Biology', _id: 'note-bio' },
  ])
  assert.strictEqual(map.get('__proto__'), 'note-proto')
  assert.strictEqual(map.get('constructor'), 'note-ctor')
  assert.strictEqual(map.get('toString'), undefined)
  assert.strictEqual(map.get('Biology'), 'note-bio')
})

test('no topic/title-keyed plain objects remain in the backend sweep', () => {
  // The dynamic-key assignments that existed were quizService
  // (topic), gapsHistory (topic), plannerService (note title), plus
  // the id-keyed title maps in gaps route and chatService. All are
  // Map / null-prototype now; fixed-key objects (rubric, metadata)
  // are not user-keyed and stay plain.
  assert.match(read('services/quizService.js'), /new Map\(\) \/\/ topicName/)
  assert.match(read('utils/gapsHistory.js'), /Object\.create\(null\)/)
  assert.doesNotMatch(read('utils/gapsHistory.js'), /Map = \{\}/)
  assert.match(read('services/plannerService.js'), /buildNoteTitleMap/)
  assert.doesNotMatch(read('services/plannerService.js'), /noteMap\[n\.title\]/)
  assert.doesNotMatch(read('routes/gaps.js'), /noteMap\[n\._id/)
  assert.doesNotMatch(read('services/chatService.js'), /titleById\[n\._id/)
})

test('long history drops oldest first and preserves system + final question', () => {
  const question = 'FINAL QUESTION: why does this work?'
  const messages = [
    { role: 'system', content: 'SYSTEM RULES '.repeat(10) },
    { role: 'user', content: 'OLDEST '.repeat(500) },
    { role: 'assistant', content: 'OLD ANSWER '.repeat(500) },
    { role: 'user', content: 'RECENT QUESTION '.repeat(20) },
    { role: 'assistant', content: 'RECENT ANSWER '.repeat(20) },
    { role: 'user', content: question },
  ]
  const capped = capMessages(messages, 2000)
  const total = capped.reduce((sum, m) => sum + m.content.length, 0)
  assert.ok(total <= 2000, `total ${total} within cap`)
  assert.strictEqual(capped[0].role, 'system')
  assert.strictEqual(capped[0].content, messages[0].content)
  assert.strictEqual(capped.at(-1).content, question)
  const joined = capped.map((m) => m.content).join('\n')
  assert.ok(!joined.includes('OLDEST'), 'oldest history dropped')
  assert.ok(joined.includes('RECENT ANSWER'), 'newest history kept')
})

test('history that alone fills the cap cannot delete the question', () => {
  // The verified failure: sequential truncation gave the final user
  // message length 0.
  const capped = capMessages([
    { role: 'system', content: 's'.repeat(100) },
    ...Array.from({ length: 8 }, (_, i) => ({
      role: i % 2 ? 'assistant' : 'user',
      content: 'h'.repeat(AI_MAX_PROMPT_CHARS),
    })),
    { role: 'user', content: 'the actual question' },
  ])
  assert.strictEqual(capped.at(-1).content, 'the actual question')
  assert.strictEqual(capped[0].content, 's'.repeat(100))
  assert.ok(capped.reduce((sum, m) => sum + m.content.length, 0) <= AI_MAX_PROMPT_CHARS)
})

test('preserved note excerpts outrank history and the marker is stripped', () => {
  const capped = capMessages([
    { role: 'system', content: 'system' },
    { role: 'user', preserve: true, content: 'EXCERPTS '.repeat(100) },
    { role: 'user', content: 'old '.repeat(500) },
    { role: 'assistant', content: 'older answer '.repeat(500) },
    { role: 'user', content: 'final question' },
  ], 1200)
  const joined = capped.map((m) => m.content).join('\n')
  assert.ok(joined.includes('EXCERPTS'), 'excerpts kept over history')
  assert.strictEqual(capped.at(-1).content, 'final question')
  assert.ok(capped.every((m) => !('preserve' in m)), 'marker never reaches provider')
  assert.ok(capped.reduce((sum, m) => sum + m.content.length, 0) <= 1200)
})

test('system and final question share the cap when both overflow it', () => {
  const capped = capMessages([
    { role: 'system', content: 's'.repeat(5000) },
    { role: 'user', content: 'q'.repeat(5000) },
  ], 1000)
  assert.strictEqual(capped.length, 2)
  assert.strictEqual(capped[0].content.length, 500)
  assert.strictEqual(capped[1].content.length, 500)
  // A small question is kept whole; the system prompt takes the rest.
  const small = capMessages([
    { role: 'system', content: 's'.repeat(AI_MAX_PROMPT_CHARS) },
    { role: 'user', content: 'b'.repeat(1000) },
  ])
  assert.strictEqual(small.at(-1).content.length, 1000)
  assert.strictEqual(
    small.reduce((sum, m) => sum + m.content.length, 0), AI_MAX_PROMPT_CHARS)
})

test('under-cap messages pass through unchanged', () => {
  const messages = [
    { role: 'system', content: 'sys' },
    { role: 'user', content: 'hi' },
  ]
  assert.deepStrictEqual(capMessages(messages, 1000), messages)
  assert.deepStrictEqual(capMessages([], 1000), [])
  assert.deepStrictEqual(capMessages(null, 1000), [])
})

test('Gemini fallback flattening keeps the final question within the cap', () => {
  // Mirror the fallback path: flattening adds marker overhead, so the
  // messages are re-capped to cap minus overhead before flattening.
  const messages = [
    { role: 'system', content: 'SYSTEM '.repeat(50) },
    ...Array.from({ length: 8 }, () => ({ role: 'assistant', content: 'h'.repeat(20000) })),
    { role: 'user', content: 'FINAL QUESTION TEXT' },
  ]
  const capped = capMessages(messages)
  let prompt = flattenMessagesForGemini(capped)
  if (prompt.length > AI_MAX_PROMPT_CHARS) {
    const overhead = prompt.length - capped.reduce((s, m) => s + m.content.length, 0)
    prompt = flattenMessagesForGemini(
      capMessages(messages, Math.max(0, AI_MAX_PROMPT_CHARS - overhead)))
  }
  prompt = capPrompt(prompt)
  assert.ok(prompt.length <= AI_MAX_PROMPT_CHARS)
  assert.ok(prompt.includes('FINAL QUESTION TEXT'), 'question survives flattening')
  assert.ok(prompt.includes('SYSTEM'), 'system turn survives flattening')
  // The fallback in groq.js uses this re-cap, not front truncation.
  assert.match(read('config/groq.js'), /AI_MAX_PROMPT_CHARS - overhead/)
})

test('single-string prompt cap keeps head instructions and tail question', () => {
  const prompt = `INSTRUCTIONS ${'x'.repeat(5000)} FINAL QUESTION`
  const capped = capPrompt(prompt, 1000)
  assert.strictEqual(capped.length, 1000)
  assert.ok(capped.startsWith('INSTRUCTIONS'))
  assert.ok(capped.endsWith('FINAL QUESTION'))
  assert.strictEqual(capPrompt('short', 1000), 'short')
  assert.strictEqual(capPrompt(prompt, 0), '')
})
