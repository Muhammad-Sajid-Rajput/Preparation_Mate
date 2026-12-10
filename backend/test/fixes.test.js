const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')

// --- Stubs, installed before any service is required ---
const calls = { resumeCreate: 0, interviewCreate: 0, userUpdate: [] }
const stubs = {
  Quiz: { findOne: async (q) => (q.userId === 'owner' ? quizDoc : null) },
  QuizResult: { create: async (d) => ({ ...d }), db: { model: () => stubs.User } },
  Note: { findOne: () => ({ select: async () => null, then: (r) => r(null) }) },
  TopicMastery: {},
  ChatSession: {
    findOne: async () => null,
    deleteOne: async (q) => { calls.deleteQuery = q; return { deletedCount: 0 } },
    create: async (d) => d,
  },
  User: { findOneAndUpdate: async (...args) => { calls.userUpdate.push(args); return stubs.userUpdateResult } },
  ResumeReview: { create: async () => { calls.resumeCreate++; return {} }, db: { model: () => stubs.User } },
  InterviewSession: {
    create: async () => { calls.interviewCreate++; return { toObject: () => ({ qas: [] }) } },
    findOne: async () => interviewSession,
  },
  ApiUsageLog: { aggregate: async () => stubs.aggregateRows, create: async () => ({}) },
  NoteChunk: {}, StudyPlan: {}, Task: {},
}
const quizDoc = {
  _id: 'quiz1', userId: 'owner', title: 'Bio',
  questions: [{ _id: 'q1', text: '2+2?', options: ['3', '4'], correctIndex: 1, topic: 'Math', explanation: 'Because.' }],
}
const qa = { reviewed: false }
const interviewSession = { qas: { id: () => ({ question: 'Q', modelAnswer: 'A', ...qa, get reviewed() { return qa.reviewed }, set reviewed(v) { qa.reviewed = v } }) }, save: async () => {} }

const origLoad = Module._load
Module._load = function (request, ...rest) {
  const base = request.split('/').pop()
  if (request.includes('models/') && stubs[base]) return stubs[base]
  if (request.endsWith('ai/geminiService')) return { generateWithFallback: async () => { throw new Error('AI down') } }
  if (request.endsWith('utils/pdfParser')) return { extractText: async () => ({ text: 'resume text', pageCount: 1 }) }
  if (request.endsWith('storage/cloudinaryService')) return { uploadFile: async () => ({ url: 'u', publicId: 'p' }) }
  return origLoad.call(this, request, ...rest)
}

const quizService = require('../services/quizService')
const chatService = require('../services/chatService')
const resumeService = require('../services/resumeService')
const interviewService = require('../services/interviewService')
const quotaGuard = require('../middleware/quotaGuard')
const adminService = require('../services/adminService')

test('taking payload contains no answers or explanations', () => {
  const out = quizService.formatQuizForTaking(quizDoc)
  const json = JSON.stringify(out)
  assert.ok(!json.includes('correctAnswer'))
  assert.ok(!json.includes('explanation'))
  assert.ok(!json.includes('Because'))
})

test('result payload still contains answers and explanations', () => {
  const out = quizService.formatQuizResult({ _id: 'r1', answers: [1], score: 100, topicScores: [] }, quizDoc)
  assert.strictEqual(out.questionReview[0].correctAnswer, '1')
  assert.strictEqual(out.questionReview[0].explanation, 'Because.')
})

test('submitting another user quiz is a 404', async () => {
  await assert.rejects(() => quizService.submitQuiz('intruder', 'quiz1', [1]),
    (e) => e.statusCode === 404)
})

test('creating a chat session on an unowned note is a 404', async () => {
  await assert.rejects(() => chatService.createSession('intruder', 'note1'),
    (e) => e.statusCode === 404)
})

test('messaging in another user session is a 404 before streaming', async () => {
  const res = { setHeader() {}, flushHeaders() { throw new Error('should not stream') } }
  await assert.rejects(() => chatService.streamMessage(res, 'sess1', 'hi', 'intruder', null),
    (e) => e.statusCode === 404)
})

test('delete session query is scoped by owner', async () => {
  await chatService.deleteSession('owner', 'sess1')
  assert.deepStrictEqual(calls.deleteQuery, { _id: 'sess1', userId: 'owner' })
})

test('resume AI failure is a 502 and saves nothing', async () => {
  await assert.rejects(
    () => resumeService.analyzeResume('u1', Buffer.from('x'), 'r.pdf', 'Dev', ''),
    (e) => e.statusCode === 502)
  assert.strictEqual(calls.resumeCreate, 0)
})

test('interview setup AI failure is a 502 and saves nothing', async () => {
  await assert.rejects(
    () => interviewService.setupInterview('u1', { role: 'Dev' }),
    (e) => e.statusCode === 502)
  assert.strictEqual(calls.interviewCreate, 0)
})

test('interview evaluation AI failure is a 502, not a fake score', async () => {
  await assert.rejects(
    () => interviewService.evaluateAnswer('u1', 's1', 'q1', 'my answer'),
    (e) => e.statusCode === 502)
})

function runQuota(type) {
  return new Promise((resolve) => {
    const req = { user: { _id: 'u1' } }
    const res = { status(c) { this.code = c; return this }, json(b) { resolve({ code: this.code, body: b }) } }
    quotaGuard(type)(req, res, (err) => resolve({ next: true, err }))
  })
}

test('quota reserves a unit before the AI call', async () => {
  calls.userUpdate = []
  stubs.userUpdateResult = { usageStats: { quizCount: 1 } }
  const out = await runQuota('quiz')
  assert.strictEqual(out.next, true)
  assert.deepStrictEqual(calls.userUpdate[0][1], { $inc: { 'usageStats.quizCount': 1 } })
})

test('quota returns 429 when today limit is reached', async () => {
  stubs.userUpdateResult = null
  const out = await runQuota('quiz')
  assert.strictEqual(out.code, 429)
})

test('admin usage: weighted latency, recorded tokens, no invented cost', async () => {
  stubs.aggregateRows = [
    { _id: { provider: 'gemini', model: 'a' }, calls: 3, totalDurationMs: 3000, totalTokens: 1500, tokenRecordedCalls: 3 },
    { _id: { provider: 'groq', model: 'b' }, calls: 1, totalDurationMs: 3000, totalTokens: 500, tokenRecordedCalls: 1 },
  ]
  delete process.env.AI_COST_PER_1K_TOKENS_USD
  const out = await adminService.getApiUsage(1)
  assert.strictEqual(out.totalCalls, 4)
  assert.strictEqual(out.totalTokens, 2000)
  assert.strictEqual(out.avgResponseMs, '1.5s')
  assert.strictEqual(out.estimatedCost, null)
  process.env.AI_COST_PER_1K_TOKENS_USD = '0.01'
  const priced = await adminService.getApiUsage(1)
  assert.strictEqual(priced.estimatedCost, '$0.02')
  delete process.env.AI_COST_PER_1K_TOKENS_USD
})

test('no fabricated fallback results remain in services', () => {
  const dir = path.join(__dirname, '..', 'services')
  const all = fs.readdirSync(dir).filter(f => f.endsWith('.js'))
    .map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n')
  assert.ok(!all.includes('atsScore: 72'))
  assert.ok(!all.includes('score = 7'))
  assert.ok(!all.includes('summary placeholder'))
})
