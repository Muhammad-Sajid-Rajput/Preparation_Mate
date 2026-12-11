const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')

// In-memory User with atomic findOneAndUpdate semantics for the exact
// filter/update shapes quotaGuard and resetQuotas use. Each call runs to
// completion without awaiting, mirroring MongoDB single-document atomicity,
// while parallel quotaGuard invocations interleave between calls, which is
// where the first-of-day race lived.
const DAY_MS = 24 * 60 * 60 * 1000
const todayStart = () => {
  const now = new Date()
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
}

let doc
let updateManyCalls
const freshDoc = (usageStats) => ({ _id: 'u1', usageStats })

function matches(filter) {
  for (const [key, cond] of Object.entries(filter)) {
    if (key === '_id') { if (doc._id !== cond) return false; continue }
    if (key === '$or') {
      const any = cond.some((sub) => matches(sub))
      if (!any) return false
      continue
    }
    const value = key.split('.').reduce((o, k) => o?.[k], doc)
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      for (const [op, operand] of Object.entries(cond)) {
        if (op === '$gte' && !(value >= operand)) return false
        if (op === '$lt' && !(value < operand)) return false
        if (op === '$gt' && !(value > operand)) return false
        if (op === '$exists' && ((value !== undefined) !== operand)) return false
      }
    } else if (value !== cond) return false
  }
  return true
}

const userStub = {
  findOneAndUpdate: async (filter, update) => {
    if (!matches(filter)) return null
    for (const [key, value] of Object.entries(update.$set || {})) {
      const parts = key.split('.')
      let target = doc
      for (const part of parts.slice(0, -1)) target = target[part] ??= {}
      target[parts.at(-1)] = value
    }
    for (const [key, delta] of Object.entries(update.$inc || {})) {
      const parts = key.split('.')
      let target = doc
      for (const part of parts.slice(0, -1)) target = target[part] ??= {}
      target[parts.at(-1)] = (target[parts.at(-1)] || 0) + delta
    }
    return doc
  },
  updateMany: async (filter, update) => {
    updateManyCalls.push({ filter, update })
    if (!matches(filter)) return { modifiedCount: 0 }
    await userStub.findOneAndUpdate(filter, update)
    return { modifiedCount: 1 }
  },
}

const origLoad = Module._load
Module._load = function (request, ...rest) {
  if (request.endsWith('models/User')) return userStub
  return origLoad.call(this, request, ...rest)
}

const quotaGuard = require('../middleware/quotaGuard')
const resetQuotas = require('../jobs/resetQuotas')
const pdfParser = require('../utils/pdfParser')

function runQuota(type) {
  return new Promise((resolve) => {
    const req = { user: { _id: 'u1' } }
    const res = {
      status(code) { this.code = code; return this },
      json(body) { resolve({ code: this.code, body, req }) },
    }
    quotaGuard(type)(req, res, (err) => resolve({ next: true, err, req }))
  })
}

test('parallel first-of-day requests all reserve, no spurious 429', async () => {
  doc = freshDoc({
    date: new Date(todayStart().getTime() - DAY_MS),
    chatCount: 50, quizCount: 20, resumeCount: 2,
    pdfCount: 10, interviewCount: 20, plannerCount: 10,
  })
  const results = await Promise.all(Array.from({ length: 5 }, () => runQuota('quiz')))
  assert.ok(results.every((r) => r.next && !r.err), JSON.stringify(results.map((r) => r.code)))
  assert.strictEqual(doc.usageStats.quizCount, 5)
  assert.strictEqual(doc.usageStats.chatCount, 0)
  assert.ok(doc.usageStats.date >= todayStart())
})

test('first-of-day race still enforces the limit (resume 2/day)', async () => {
  doc = freshDoc({ date: new Date(todayStart().getTime() - DAY_MS), resumeCount: 2 })
  const results = await Promise.all(Array.from({ length: 3 }, () => runQuota('resume')))
  assert.strictEqual(results.filter((r) => r.next).length, 2)
  assert.strictEqual(results.filter((r) => r.code === 429).length, 1)
  assert.strictEqual(doc.usageStats.resumeCount, 2)
})

test('parallel same-day requests cannot slip past the limit', async () => {
  doc = freshDoc({ date: new Date(), resumeCount: 1 })
  const results = await Promise.all(Array.from({ length: 3 }, () => runQuota('resume')))
  assert.strictEqual(results.filter((r) => r.next).length, 1)
  assert.strictEqual(results.filter((r) => r.code === 429).length, 2)
  assert.strictEqual(doc.usageStats.resumeCount, 2)
})

test('missing usageStats date is treated as a new day', async () => {
  doc = freshDoc({})
  const out = await runQuota('chat')
  assert.strictEqual(out.next, true)
  assert.strictEqual(doc.usageStats.chatCount, 1)
})

test('refundIfEarly returns the unit once, only for early failures', async () => {
  doc = freshDoc({ date: new Date(), chatCount: 0 })
  const out = await runQuota('chat')
  assert.strictEqual(doc.usageStats.chatCount, 1)

  // AI failure after the call: unit stays spent.
  const aiErr = Object.assign(new Error('AI down'), { statusCode: 502 })
  assert.strictEqual(await quotaGuard.refundIfEarly(out.req, aiErr), false)
  assert.strictEqual(doc.usageStats.chatCount, 1)

  // Early failure (unknown session): refunded exactly once.
  const earlyErr = Object.assign(new Error('Session not found'), { statusCode: 404, refundQuota: true })
  assert.strictEqual(await quotaGuard.refundIfEarly(out.req, earlyErr), true)
  assert.strictEqual(doc.usageStats.chatCount, 0)
  assert.strictEqual(await quotaGuard.refundIfEarly(out.req, earlyErr), false)
  assert.strictEqual(doc.usageStats.chatCount, 0)
})

test('refund landing after midnight cannot eat the new day allowance', async () => {
  doc = freshDoc({ date: new Date(), quizCount: 3 })
  const req = {
    user: { _id: 'u1' },
    quotaReservation: {
      type: 'quiz',
      dayStart: new Date(todayStart().getTime() - DAY_MS),
      refunded: false,
    },
  }
  assert.strictEqual(await quotaGuard.refund(req), false)
  assert.strictEqual(doc.usageStats.quizCount, 3)
})

test('midnight cron only resets stale counters, never fresh reservations', async () => {
  updateManyCalls = []
  doc = freshDoc({ date: new Date(), quizCount: 4, chatCount: 2 })
  await resetQuotas()
  assert.strictEqual(updateManyCalls.length, 1)
  assert.ok(Array.isArray(updateManyCalls[0].filter.$or), 'cron filter must be scoped, not {}')
  assert.strictEqual(doc.usageStats.quizCount, 4)
  assert.strictEqual(doc.usageStats.chatCount, 2)

  doc = freshDoc({ date: new Date(todayStart().getTime() - DAY_MS), quizCount: 20 })
  await resetQuotas()
  assert.strictEqual(doc.usageStats.quizCount, 0)
  assert.ok(doc.usageStats.date >= todayStart())
})

test('unparseable PDF is a 400 marked for quota refund', async () => {
  await assert.rejects(
    () => pdfParser.extractText(Buffer.from('this is not a pdf')),
    (e) => e.statusCode === 400 && e.refundQuota === true)
})

test('limits are unchanged and a bogus env limit cannot disable them', () => {
  const saved = process.env.DAILY_RESUME_LIMIT
  delete process.env.DAILY_RESUME_LIMIT
  assert.strictEqual(quotaGuard.LIMITS().resume, 2)
  process.env.DAILY_RESUME_LIMIT = '-5'
  assert.strictEqual(quotaGuard.LIMITS().resume, 2)
  if (saved === undefined) delete process.env.DAILY_RESUME_LIMIT
  else process.env.DAILY_RESUME_LIMIT = saved
})

test('routes validate before reserving and refund early failures', () => {
  const routesDir = path.join(__dirname, '..', 'routes')
  const read = (name) => fs.readFileSync(path.join(routesDir, name), 'utf8')
  // Rate limiter and input validity run ahead of quotaGuard on AI routes.
  assert.match(read('quizzes.js'), /router\.post\('\/generate', aiRoutes, validateGenerate, quotaGuard\('quiz'\)/)
  assert.match(read('chat.js'), /router\.post\('\/message', chatLimiter, validateMessage, quotaGuard\('chat'\)/)
  // Uploads reserve quota before multer buffers the file; field
  // validation after multer refunds the unit when it rejects.
  assert.match(read('notes.js'), /uploadLimiter, rejectOversizeUpload\('pdf'\), quotaGuard\('pdf'\), validateUpload\('pdf'\), validateNoteUpload/)
  assert.match(read('resume.js'), /uploadLimiter, rejectOversizeUpload\('resume'\), quotaGuard\('resume'\), validateUpload\('resume'\), validateAnalyze/)
  assert.ok(read('notes.js').includes('quotaGuard.refund(req)'), 'notes refund')
  assert.ok(read('resume.js').includes('quotaGuard.refund(req)'), 'resume refund')
  assert.match(read('interview.js'), /router\.post\('\/setup', aiRoutes, validateSetup, quotaGuard\('interview'\)/)
  assert.match(read('interview.js'), /router\.post\('\/evaluate', aiRoutes, validateEvaluate, quotaGuard\('interview'\)/)
  assert.match(read('planner.js'), /validatePlan, quotaGuard\('planner'\)/)
  assert.match(read('planner.js'), /requireRecalculablePlan, quotaGuard\('planner'\)/)
  // Every quota route refunds pre-AI failures instead of burning the unit.
  for (const name of ['quizzes.js', 'chat.js', 'notes.js', 'resume.js', 'interview.js', 'planner.js']) {
    assert.ok(read(name).includes('quotaGuard.refundIfEarly(req, err)'), name)
  }
})
