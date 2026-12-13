const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')

// Chunk 6: note pipeline sweeper/cleanup, retrieval ready-only, atomic
// mastery, quiz option validation, interview re-evaluation, chat caps.
// In-memory stubs mirror MongoDB single-document atomicity: each stub
// update runs to completion synchronously, parallel callers interleave
// between calls, which is where the races lived.

const U = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const N1 = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const N2 = 'cccccccccccccccccccccccc'

let state
function resetState() {
  state = {
    notes: new Map(),
    chunks: [],
    mastery: new Map(),
    masteryFailOnce11000: false,
    masteryAlwaysFail: false,
    quiz: null,
    quizResultExisting: null,
    quizResultCreateError: null,
    interviewSession: null,
    interviewClaim: { _id: 's1' },
    interviewUpdateArgs: null,
    generateCalls: 0,
    generateImpl: null,
    embedImpl: null,
    chunkTexts: ['chunk one', 'chunk two'],
    vectorChunks: [],
    vectorError: null,
    vectorPipeline: null,
    manualQuery: null,
    chatAggregateRows: [],
    chatPipeline: null,
    chatSessionDoc: null,
  }
}
resetState()

const eq = (a, b) => String(a) === String(b)
function matches(doc, filter) {
  for (const [key, cond] of Object.entries(filter)) {
    if (key === '$or') {
      if (!cond.some((sub) => matches(doc, sub))) return false
      continue
    }
    const value = doc[key]
    if (cond && typeof cond === 'object' && !(cond instanceof Date) && !Array.isArray(cond)
        && Object.keys(cond).some((k) => k.startsWith('$'))) {
      for (const [op, operand] of Object.entries(cond)) {
        if (op === '$lt' && !(value < operand)) return false
        if (op === '$in' && !operand.some((o) => eq(o, value))) return false
        if (op === '$ne' && eq(value, operand)) return false
        if (op === '$eq' && !eq(value, operand)) return false
        if (op === '$exists' && ((value !== undefined) !== operand)) return false
      }
    } else if (!eq(value, cond)) return false
  }
  return true
}
const chain = (result) => ({
  select: () => chain(result),
  limit: () => chain(result),
  sort: () => chain(result),
  maxTimeMS: () => chain(result),
  lean: async () => result,
  then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
})

const NoteStub = {
  exists: async (filter) => {
    const doc = [...state.notes.values()].find((n) => matches(n, filter))
    return doc ? { _id: doc._id } : null
  },
  find: (filter) => chain([...state.notes.values()].filter((n) => matches(n, filter))),
  findOne: (filter) => chain([...state.notes.values()].find((n) => matches(n, filter)) || null),
  findOneAndUpdate: async (filter, update) => {
    const doc = [...state.notes.values()].find((n) => matches(n, filter))
    if (!doc) return null
    Object.assign(doc, update.$set || {})
    return doc
  },
  create: async (d) => { state.notes.set(String(d._id), d); return d },
  deleteOne: async (filter) => {
    const doc = [...state.notes.values()].find((n) => matches(n, filter))
    if (doc) state.notes.delete(String(doc._id))
    return { deletedCount: doc ? 1 : 0 }
  },
}
const NoteChunkStub = {
  insertMany: async (docs) => { state.chunks.push(...docs); return docs },
  deleteMany: async (filter) => {
    const before = state.chunks.length
    state.chunks = state.chunks.filter((c) => !matches(c, filter))
    return { deletedCount: before - state.chunks.length }
  },
  aggregate: async (pipeline) => {
    state.vectorPipeline = pipeline
    if (state.vectorError) throw state.vectorError
    return state.vectorChunks
  },
  find: (query) => {
    state.manualQuery = query
    return chain(state.chunks.filter((c) => matches(c, query)))
  },
}

// Minimal evaluator for the aggregation-pipeline update recordTopicMastery
// sends, so concurrent increments run against real computed totals.
function evalExpr(expr, doc) {
  if (typeof expr === 'string' && expr.startsWith('$')) return doc[expr.slice(1)]
  if (!expr || typeof expr !== 'object' || expr instanceof Date) return expr
  const [op, arg] = Object.entries(expr)[0]
  const vals = Array.isArray(arg) ? arg.map((a) => evalExpr(a, doc)) : arg
  switch (op) {
    case '$add': return vals.reduce((a, b) => a + b, 0)
    case '$multiply': return vals.reduce((a, b) => a * b, 1)
    case '$divide': return vals[0] / vals[1]
    case '$ifNull': return vals[0] ?? vals[1]
    case '$cond': return vals[0] ? vals[1] : vals[2]
    case '$gt': return vals[0] > vals[1]
    case '$lt': return vals[0] < vals[1]
    case '$round': return Math.round(vals[0])
    default: throw new Error(`unsupported operator ${op}`)
  }
}
const TopicMasteryStub = {
  findOneAndUpdate: async (filter, pipeline) => {
    if (state.masteryAlwaysFail) throw new Error('mastery store down')
    if (state.masteryFailOnce11000) {
      state.masteryFailOnce11000 = false
      throw Object.assign(new Error('duplicate key'), { code: 11000 })
    }
    const key = `${filter.userId}|${filter.topic}`
    const doc = state.mastery.get(key) || { userId: filter.userId, topic: filter.topic }
    for (const stage of pipeline) {
      for (const [field, expr] of Object.entries(stage.$set)) {
        doc[field] = evalExpr(expr, doc)
      }
    }
    state.mastery.set(key, doc)
    return doc
  },
}
const QuizStub = {
  findOne: async (q) => (state.quiz && eq(state.quiz.userId, q.userId) ? state.quiz : null),
}
const QuizResultStub = {
  findOne: async () => state.quizResultExisting,
  create: async (d) => {
    if (state.quizResultCreateError) throw state.quizResultCreateError
    return { ...d }
  },
  db: { model: () => ({ recordActivityFor: async () => {} }) },
}
const InterviewSessionStub = {
  findOne: async () => state.interviewSession,
  findOneAndUpdate: async (...args) => {
    state.interviewUpdateArgs = args
    return state.interviewClaim
  },
}
const ChatSessionStub = {
  aggregate: async (pipeline) => { state.chatPipeline = pipeline; return state.chatAggregateRows },
  findOne: () => chain(state.chatSessionDoc),
  create: async (d) => d,
  deleteOne: async () => ({ deletedCount: 1 }),
  deleteMany: async () => ({ deletedCount: 0 }),
  find: () => chain([]),
  updateMany: async () => ({}),
}
const stubs = {
  Note: NoteStub, NoteChunk: NoteChunkStub, TopicMastery: TopicMasteryStub,
  Quiz: QuizStub, QuizResult: QuizResultStub, InterviewSession: InterviewSessionStub,
  ChatSession: ChatSessionStub, Task: { updateMany: async () => ({}) },
}

const origLoad = Module._load
Module._load = function (request, ...rest) {
  const base = request.split('/').pop()
  if (request.includes('models/') && stubs[base]) return stubs[base]
  if (request.endsWith('ai/geminiService')) {
    return {
      generateWithFallback: async (prompt) => {
        state.generateCalls++
        if (state.generateImpl) return state.generateImpl(prompt)
        if (prompt.includes('extract 3 to 6')) return { text: '["Algebra","Geometry"]' }
        if (prompt.includes('Evaluate the candidate')) {
          return { text: '{"feedback":"Good","score":8}' }
        }
        return { text: 'A summary.' }
      },
    }
  }
  if (request.endsWith('ai/embeddingService')) {
    return {
      embedTexts: async (texts) => {
        if (state.embedImpl) return state.embedImpl(texts)
        return texts.map(() => [1, 0])
      },
      embedText: async () => [1, 0],
      selectChunksToEmbed: (texts) => texts.map((text, index) => ({ text, index })),
    }
  }
  if (request.endsWith('rag/chunkService')) return { chunkText: () => state.chunkTexts }
  if (request.endsWith('utils/pdfParser')) return { extractText: async () => ({ text: 'x', pageCount: 1 }) }
  if (request.endsWith('storage/cloudinaryService')) {
    return { uploadFile: async () => ({ url: 'u', publicId: 'p' }), deleteFile: async () => {} }
  }
  return origLoad.call(this, request, ...rest)
}

const noteService = require('../services/noteService')
const retrievalService = require('../services/rag/retrievalService')
const quizService = require('../services/quizService')
const interviewService = require('../services/interviewService')
const chatService = require('../services/chatService')

const addNote = (overrides = {}) => {
  const note = {
    _id: N1, userId: U, title: 'Bio', processingStatus: 'pending',
    updatedAt: new Date(), ...overrides,
  }
  state.notes.set(String(note._id), note)
  return note
}

// --- Note pipeline ---

test('sweeper fails stale pending notes and deletes their chunks only', async () => {
  resetState()
  const now = new Date()
  const stale = addNote({ updatedAt: new Date(now - noteService.STALE_PENDING_MS - 1000) })
  addNote({ _id: N2, updatedAt: now }) // fresh pending: untouched
  state.chunks.push(
    { noteId: N1, userId: U, text: 'orphan' },
    { noteId: N2, userId: U, text: 'live' },
  )
  const swept = await noteService.sweepStalePendingNotes(now)
  assert.strictEqual(swept, 1)
  assert.strictEqual(stale.processingStatus, 'failed')
  assert.strictEqual(state.notes.get(N2).processingStatus, 'pending')
  assert.deepStrictEqual(state.chunks.map((c) => c.text), ['live'])
})

test('processing a live note marks it ready and keeps chunks', async () => {
  resetState()
  const note = addNote()
  const out = await noteService.processNoteInBackground(note, 'document text')
  assert.strictEqual(out.ready, true)
  assert.strictEqual(note.processingStatus, 'ready')
  assert.strictEqual(note.summary, 'A summary.')
  assert.strictEqual(state.chunks.length, 2)
})

test('delete during embedding aborts before chunks are written', async () => {
  resetState()
  const note = addNote()
  state.embedImpl = async (texts) => {
    state.notes.delete(N1) // user deletes mid-processing
    return texts.map(() => [1, 0])
  }
  const out = await noteService.processNoteInBackground(note, 'document text')
  assert.strictEqual(out.aborted, true)
  assert.strictEqual(state.chunks.length, 0)
  assert.strictEqual(state.notes.has(N1), false)
})

test('delete during summary does not resurrect the note or its chunks', async () => {
  resetState()
  const note = addNote()
  state.generateImpl = async (prompt) => {
    state.notes.delete(N1)
    if (prompt.includes('extract 3 to 6')) return { text: '["Algebra"]' }
    return { text: 'A summary.' }
  }
  const out = await noteService.processNoteInBackground(note, 'document text')
  assert.strictEqual(out.aborted, true)
  assert.strictEqual(state.notes.has(N1), false)
  assert.strictEqual(state.chunks.length, 0)
})

test('processing failure deletes partial chunks and marks note failed', async () => {
  resetState()
  const note = addNote()
  state.generateImpl = async () => { throw new Error('AI down') }
  await assert.rejects(() => noteService.processNoteInBackground(note, 'document text'))
  assert.strictEqual(note.processingStatus, 'failed')
  assert.strictEqual(state.chunks.length, 0)
})

test('server wires the sweeper on startup and on an interval', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8')
  assert.ok(server.includes('sweepStalePendingNotes'))
  assert.ok(server.includes('runNoteSweeper()'))
  assert.ok(server.includes('setInterval(runNoteSweeper'))
})

// --- Retrieval ready-only ---

test('retrieval returns nothing for a failed or pending note', async () => {
  resetState()
  retrievalService.invalidateReadyNoteCache()
  addNote({ processingStatus: 'failed' })
  state.chunks.push({ noteId: N1, userId: U, text: 'orphan', chunkIndex: 0, embedding: [1, 0] })
  const out = await retrievalService.retrieveRelevantChunks(U, N1, [1, 0])
  assert.deepStrictEqual(out, [])
  assert.strictEqual(state.vectorPipeline, null)
})

test('retrieval scopes vector and manual search to ready notes only', async () => {
  resetState()
  retrievalService.invalidateReadyNoteCache()
  addNote({ processingStatus: 'ready' })
  addNote({ _id: N2, processingStatus: 'failed' })
  state.vectorChunks = [{ text: 'ready chunk', chunkIndex: 0, noteId: N1, score: 0.9 }]
  const out = await retrievalService.retrieveRelevantChunks(U, null, [1, 0])
  assert.strictEqual(out.length, 1)
  const filter = state.vectorPipeline[0].$vectorSearch.filter
  assert.deepStrictEqual(filter.noteId.$in.map(String), [N1])

  // Manual fallback gets the same ready-only scope.
  state.vectorChunks = []
  state.chunks.push(
    { noteId: N1, userId: U, text: 'ready chunk', chunkIndex: 0, embedding: [1, 0] },
    { noteId: N2, userId: U, text: 'failed chunk', chunkIndex: 0, embedding: [1, 0] },
  )
  const manual = await retrievalService.retrieveRelevantChunks(U, null, [1, 0])
  assert.deepStrictEqual(state.manualQuery.noteId.$in.map(String), [N1])
  assert.deepStrictEqual(manual.map((c) => c.text), ['ready chunk'])
})

// --- Quiz validation ---

test('quiz validation rejects options that filtering would shift', () => {
  // Empty first option: filtering would move "Paris" to index 0 while
  // correctIndex stays 1, silently grading "London" as correct.
  assert.throws(
    () => quizService.validateQuestion(
      { text: 'Capital?', options: ['', 'Paris', 'London'], correctIndex: 1 }, 0),
    (e) => e.statusCode === 502)
  assert.throws(
    () => quizService.validateQuestion(
      { text: 'Q', options: ['A', 42], correctIndex: 0 }, 0),
    (e) => e.statusCode === 502)
  assert.throws(
    () => quizService.validateQuestion(
      { text: 'Q', options: ['A', 'A'], correctIndex: 0 }, 0),
    (e) => e.statusCode === 502)
})

test('quiz validation rejects a bad correctIndex and keeps a good one exact', () => {
  for (const correctIndex of [2, -1, 0.5, '1', null, true]) {
    assert.throws(
      () => quizService.validateQuestion(
        { text: 'Q', options: ['A', 'B'], correctIndex }, 0),
      (e) => e.statusCode === 502, `correctIndex ${correctIndex}`)
  }
  const ok = quizService.validateQuestion(
    { text: 'Capital?', options: [' Paris ', 'London'], correctIndex: 0, topic: 'Geo' }, 0)
  assert.deepStrictEqual(ok.options, ['Paris', 'London'])
  assert.strictEqual(ok.correctIndex, 0)
})

// --- TopicMastery atomicity ---

test('concurrent mastery increments lose nothing', async () => {
  resetState()
  await Promise.all(Array.from({ length: 10 }, () =>
    quizService.recordTopicMastery(U, { topic: 'Algebra', total: 2, correct: 1 })))
  const doc = state.mastery.get(`${U}|Algebra`)
  assert.strictEqual(doc.attempts, 20)
  assert.strictEqual(doc.correct, 10)
  assert.strictEqual(doc.masteryScore, 50)
  assert.strictEqual(doc.weakFlag, true)
})

test('mastery upsert retries a duplicate-key collision once', async () => {
  resetState()
  state.masteryFailOnce11000 = true
  const doc = await quizService.recordTopicMastery(U, { topic: 'Geo', total: 4, correct: 4 })
  assert.strictEqual(doc.attempts, 4)
  assert.strictEqual(doc.masteryScore, 100)
  assert.strictEqual(doc.weakFlag, false)
})

test('submit commits result even if mastery update fails', async () => {
  resetState()
  state.quiz = {
    _id: 'quiz1', userId: U,
    questions: [{ _id: 'q1', text: '2+2?', options: ['3', '4'], correctIndex: 1, topic: 'Math' }],
  }
  state.masteryAlwaysFail = true
  const result = await quizService.submitQuiz(U, 'quiz1', [1])
  assert.strictEqual(result.score, 100)
})

test('concurrent double-submit duplicate key becomes a 409', async () => {
  resetState()
  state.quiz = {
    _id: 'quiz1', userId: U,
    questions: [{ _id: 'q1', text: '2+2?', options: ['3', '4'], correctIndex: 1, topic: 'Math' }],
  }
  state.quizResultCreateError = Object.assign(new Error('dup'), { code: 11000 })
  await assert.rejects(() => quizService.submitQuiz(U, 'quiz1', [1]),
    (e) => e.statusCode === 409)
})

// --- Interview re-evaluation ---

const interviewWith = (qa) => {
  state.interviewSession = { qas: { id: () => qa }, save: async () => {} }
}

test('re-evaluating a reviewed question is a 409 before any AI call', async () => {
  resetState()
  interviewWith({ question: 'Q', modelAnswer: 'A', reviewed: true, score: 3 })
  await assert.rejects(
    () => interviewService.evaluateAnswer(U, 's1', 'q1', 'the model answer'),
    (e) => e.statusCode === 409 && e.refundQuota === true)
  assert.strictEqual(state.generateCalls, 0)
})

test('losing the concurrent evaluation claim is a 409 before any AI call, quota refunded', async () => {
  resetState()
  interviewWith({ question: 'Q', modelAnswer: 'A', reviewed: false })
  state.interviewClaim = null
  await assert.rejects(
    () => interviewService.evaluateAnswer(U, 's1', 'q1', 'my answer'),
    (e) => e.statusCode === 409 && e.refundQuota === true)
  // The claim is taken before the AI call, so the loser spends nothing.
  assert.strictEqual(state.generateCalls, 0)
  const [filter, update] = state.interviewUpdateArgs
  assert.deepStrictEqual(filter.qas.$elemMatch.reviewed, { $ne: true })
  assert.ok(filter.qas.$elemMatch.$or.some((c) => 'evaluatingAt' in c))
  assert.ok(update.$set['qas.$.evaluatingAt'] instanceof Date)
})

test('first evaluation claims atomically and reveals the model answer', async () => {
  resetState()
  interviewWith({ question: 'Q', modelAnswer: 'A', reviewed: false })
  const out = await interviewService.evaluateAnswer(U, 's1', 'q1', 'my answer')
  assert.strictEqual(out.score, 8)
  assert.strictEqual(out.modelAnswer, 'A')
  assert.strictEqual(state.interviewUpdateArgs[1].$set['qas.$.reviewed'], true)
})

// --- Chat caps and list projection ---

test('session list projection carries no message history', async () => {
  resetState()
  state.chatAggregateRows = [{ _id: N1, title: 'T', messageCount: 42, lastMessagePreview: 'hi' }]
  const out = await chatService.getSessions(U, 'null')
  const project = state.chatPipeline.find((s) => s.$project).$project
  assert.strictEqual(project.messages, undefined)
  assert.ok(project.messageCount)
  assert.ok(project.lastMessagePreview)
  assert.strictEqual(out[0].id, N1)
  assert.strictEqual(out[0].messages, undefined)
})

test('getSession returns only the newest capped slice of a legacy session', async () => {
  resetState()
  state.chatSessionDoc = {
    _id: N1, title: 'T',
    messages: Array.from({ length: 250 }, (_, i) => ({ role: 'user', content: `m${i}` })),
  }
  const out = await chatService.getSession(U, N1)
  assert.strictEqual(out.messages.length, chatService.MAX_MESSAGES)
  assert.strictEqual(out.messages[0].content, 'm50')
  state.chatSessionDoc = null
  assert.strictEqual(await chatService.getSession(U, N1), null)
})

test('message persist update trims to the cap and caps lengths', () => {
  const update = chatService.buildMessagePushUpdate(
    'u'.repeat(30000), 'a'.repeat(30000), [], 'Title')
  assert.strictEqual(update.$push.messages.$slice, -chatService.MAX_MESSAGES)
  const [userMsg, assistantMsg] = update.$push.messages.$each
  assert.strictEqual(userMsg.content.length, chatService.MAX_MESSAGE_CHARS)
  assert.strictEqual(assistantMsg.content.length, chatService.MAX_MESSAGE_CHARS)
})
