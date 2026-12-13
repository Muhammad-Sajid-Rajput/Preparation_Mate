const test = require('node:test')
const assert = require('node:assert')
const Module = require('node:module')

// Stubs installed before plannerService is required, so tests can prove
// expired plans are rejected before AI/quota-side effects and that a
// failed create never deletes the existing plan.
const state = {}
const reset = () => {
  state.plan = null
  state.tasks = []
  state.aiText = '[]'
  state.aiCalls = 0
  state.taskDeleteMany = []
  state.planDeletes = []
  state.planCreates = []
  state.planUpdates = []
  state.taskInserts = []
  state.taskUpdates = []
}
reset()

const query = (arr) => {
  arr.select = () => query(arr)
  arr.lean = () => query(arr)
  arr.populate = () => query(arr)
  arr.limit = () => query(arr)
  const nativeSort = Array.prototype.sort
  arr.sort = function () { return query(this) }
  arr._nativeSort = nativeSort
  return arr
}

class FakeStudyPlan {
  constructor(fields) { Object.assign(this, fields) }
  async validate() {
    if (!this.examName || this.examName.length > 100) throw new Error('examName too long')
    if (Number.isNaN(new Date(this.examDate).getTime())) throw new Error('bad examDate')
  }
  static async findOne(q) {
    if (!state.plan) return null
    if (q._id && state.plan._id !== q._id) return null
    return state.plan
  }
  static async findByIdAndDelete(id) { state.planDeletes.push(id); state.plan = null }
  static async findByIdAndUpdate(id, fields) { state.planUpdates.push({ id, fields }) }
  static async findOneAndUpdate(q, update) {
    // Create-before-delete replace: plan fields update in place.
    state.planUpdates.push({ id: q._id, fields: update.$set })
    if (!state.plan || state.plan._id !== q._id) return null
    Object.assign(state.plan, update.$set)
    return state.plan
  }
  static async create(fields) {
    state.planCreates.push(fields)
    const plan = { ...fields, _id: 'new-plan', createdAt: new Date() }
    plan.toObject = () => ({ ...fields, _id: 'new-plan' })
    state.plan = plan
    return plan
  }
}

class FakeTask {
  constructor(fields) { Object.assign(this, fields) }
  async validate() {
    if (!this.title) throw new Error('title required')
    if (Number.isNaN(new Date(this.dateAssigned).getTime())) throw new Error('bad dateAssigned')
    if (!['high', 'medium', 'low'].includes(this.priority)) throw new Error('bad priority')
  }
  static find(q = {}) {
    let rows = state.tasks.filter((t) => !q.planId || t.planId === q.planId)
    if (q.completed !== undefined) rows = rows.filter((t) => t.completed === q.completed)
    if (q.dateAssigned) {
      rows = rows.filter((t) =>
        (!q.dateAssigned.$gte || t.dateAssigned >= q.dateAssigned.$gte)
        && (!q.dateAssigned.$lt || t.dateAssigned < q.dateAssigned.$lt))
    }
    return query([...rows])
  }
  static async findOne(q) {
    return state.tasks.find((t) => t._id === q._id && t.userId === q.userId) || null
  }
  static async findOneAndUpdate(q, fields) {
    state.taskUpdates.push({ q, fields })
    const task = state.tasks.find((t) => t._id === q._id)
    if (task) Object.assign(task, fields)
    return task || null
  }
  static async deleteMany(q) {
    state.taskDeleteMany.push(q)
    const ids = q._id?.$in ? new Set(q._id.$in.map(String)) : null
    state.tasks = state.tasks.filter((t) => {
      if (ids && !ids.has(String(t._id))) return true
      if (q.planId && t.planId !== q.planId) return true
      if (q.completed !== undefined && t.completed !== q.completed) return true
      return false
    })
  }
  static async insertMany(docs) {
    state.taskInserts.push(docs)
    const inserted = docs.map((doc, i) => {
      const task = { ...doc, _id: `inserted-${state.tasks.length + i}` }
      task.toObject = () => ({ ...doc, _id: task._id })
      state.tasks.push(task)
      return task
    })
    return inserted
  }
}

const origLoad = Module._load
Module._load = function (request, ...rest) {
  if (request.endsWith('ai/geminiService')) {
    return {
      generateWithFallback: async () => {
        state.aiCalls++
        return { text: state.aiText, modelUsed: 'stub' }
      },
    }
  }
  if (request.endsWith('config/ai')) return { PLANNER_MODEL: 'stub' }
  if (request.endsWith('models/StudyPlan')) return FakeStudyPlan
  if (request.endsWith('models/Task')) return FakeTask
  if (request.endsWith('models/Note')) return { find: () => query([]) }
  if (request.endsWith('models/TopicMastery')) return { find: () => query([]) }
  if (request.endsWith('models/QuizResult')) return { find: () => query([]) }
  if (request.endsWith('models/ApiUsageLog')) return {}
  if (request.endsWith('models/User')) {
    return { findById: async () => null, findByIdAndUpdate: async () => null }
  }
  return origLoad.call(this, request, ...rest)
}

const planner = require('../services/plannerService')
const { _test } = planner

const dayStr = (offset) =>
  new Date(Date.now() + offset * 86400000).toISOString().split('T')[0]
const dayDate = (offset) => new Date(`${dayStr(offset)}T00:00:00.000Z`)

const makePlan = (examOffset, extra = {}) => {
  const plan = {
    _id: 'plan1', userId: 'user1', examName: 'Finals',
    examDate: dayDate(examOffset), dailyTargetHours: 3,
    status: 'active', healthStatus: 'critical', recoveryMode: true,
    readinessScore: 42, createdAt: dayDate(-30), ...extra,
  }
  plan.toObject = () => ({ ...plan, toObject: undefined })
  state.plan = plan
  return plan
}

const makeTask = (id, offset, extra = {}) => {
  const task = {
    _id: id, planId: 'plan1', userId: 'user1', title: `Task ${id}`,
    type: 'read', topic: 'Testing', dateAssigned: dayDate(offset),
    estimatedMins: 30, priority: 'medium', completed: false, ...extra,
  }
  task.toObject = () => ({ ...task, toObject: undefined })
  state.tasks.push(task)
  return task
}

test('past examDate is rejected with 400 before AI, old plan preserved', async () => {
  reset(); makePlan(10); makeTask('t1', 1)
  assert.throws(
    () => planner.validatePlanInput({ examName: 'X', examDate: dayStr(-1), dailyTargetHours: 2 }),
    (e) => e.statusCode === 400 && /past/.test(e.message)
  )
  await assert.rejects(
    planner.createPlan({ userId: 'user1', examName: 'X', examDate: dayStr(-156), dailyTargetHours: 2 }),
    (e) => e.statusCode === 400
  )
  assert.strictEqual(state.aiCalls, 0)
  assert.deepStrictEqual(state.planDeletes, [])
  assert.deepStrictEqual(state.taskDeleteMany, [])
  assert.ok(state.plan)
})

test('exam day itself is active, day after is expired, days clamp at 0', () => {
  assert.strictEqual(_test.isPlanExpired({ examDate: dayDate(0) }), false)
  assert.strictEqual(_test.isExamToday(dayDate(0)), true)
  assert.strictEqual(_test.isPlanExpired({ examDate: dayDate(-1) }), true)
  assert.strictEqual(_test.getDaysUntilExam(dayDate(-156)), 0)
  assert.strictEqual(_test.getDaysUntilExam(dayDate(0)), 0)
  assert.strictEqual(_test.getDaysUntilExam(dayDate(5)), 5)
  // Today is a valid create date.
  const ok = planner.validatePlanInput({ examName: 'X', examDate: dayStr(0), dailyTargetHours: 2 })
  assert.strictEqual(ok.examDateStr, dayStr(0))
})

test('examName is sliced to the model maxlength of 100, topics sanitized', () => {
  const input = planner.validatePlanInput({
    examName: 'A'.repeat(200), examDate: dayStr(10), dailyTargetHours: 99,
    topics: [{ topic: ' T ', priority: 'HIGH', hours: 500, source: 42 }, { topic: '' }, 'junk'],
    sourceNotes: ['507f1f77bcf86cd799439011', 42, ''],
  })
  assert.strictEqual(input.examName.length, 100)
  assert.strictEqual(input.dailyTargetHours, 16)
  assert.deepStrictEqual(input.topics, [{ topic: 'T', priority: 'high', hours: 100, source: 'manual' }])
  assert.deepStrictEqual(input.sourceNotes, ['507f1f77bcf86cd799439011'])
})

test('getPlan returns expired summary with frozen readiness, no writes', async () => {
  reset(); makePlan(-156)
  makeTask('t1', -160, { completed: true })
  makeTask('t2', -159)
  makeTask('t3', -158, { completed: true })
  const plan = await planner.getPlan('user1')
  assert.strictEqual(plan.expired, true)
  assert.strictEqual(plan.status, 'expired')
  assert.strictEqual(plan.recoveryMode, false)
  assert.strictEqual(plan.meta.daysUntilExam, 0)
  assert.strictEqual(plan.meta.daysLeft, 0)
  assert.strictEqual(plan.meta.recalcNeeded, false)
  assert.strictEqual(plan.meta.recoveryMode, false)
  assert.strictEqual(plan.readinessScore, 42)
  assert.deepStrictEqual(plan.summary, {
    ended: true, targetDate: dayDate(-156),
    completedTasks: 2, totalTasks: 3, progressPct: 67, readinessScore: 42,
  })
  assert.strictEqual(plan.tasks.length, 3)
  assert.deepStrictEqual(state.planUpdates, [])
})

test('getPlan on exam day is active with Exam today and 0 days, readiness not NaN on 0 tasks', async () => {
  reset(); makePlan(0, { healthStatus: 'on_track', recoveryMode: false, readinessScore: 0 })
  const plan = await planner.getPlan('user1')
  assert.strictEqual(plan.expired, false)
  assert.strictEqual(plan.examToday, true)
  assert.strictEqual(plan.meta.daysUntilExam, 0)
  assert.ok(Number.isFinite(plan.readinessScore))
  assert.ok(Number.isFinite(_test.computeReadiness({
    completedTasks: 0, totalTasks: 0, avgMastery: 50, daysLeft: 0, totalDays: 1,
  })))
})

test('mission for expired plan is empty with clamped days and summary', async () => {
  reset(); makePlan(-2)
  makeTask('t1', -5, { completed: true })
  makeTask('t2', 0)
  const mission = await planner.getTodaysMission('user1')
  assert.strictEqual(mission.expired, true)
  assert.strictEqual(mission.daysLeft, 0)
  assert.deepStrictEqual(mission.tasks, [])
  assert.strictEqual(mission.summary.completedTasks, 1)
  assert.strictEqual(mission.summary.totalTasks, 2)
})

test('mission sorts high priority first, not alphabetically', async () => {
  reset(); makePlan(10)
  makeTask('low', 0, { priority: 'low', title: 'Low task' })
  makeTask('high', 0, { priority: 'high', title: 'High task' })
  makeTask('med', 0, { priority: 'medium', title: 'Med task' })
  const mission = await planner.getTodaysMission('user1')
  assert.deepStrictEqual(mission.tasks.map((t) => t.priority), ['high', 'medium', 'low'])
  assert.strictEqual(mission.daysLeft, 10)
})

test('recalculate guard rejects expired and exam-day plans before AI', async () => {
  reset(); makePlan(-1)
  await assert.rejects(planner.assertRecalculable('user1'),
    (e) => e.statusCode === 400 && /ended/.test(e.message))
  await assert.rejects(planner.recalculatePlan('user1'), (e) => e.statusCode === 400)
  assert.strictEqual(state.aiCalls, 0)

  reset(); makePlan(0)
  await assert.rejects(planner.assertRecalculable('user1'),
    (e) => e.statusCode === 400 && /today/.test(e.message))

  reset(); makePlan(3)
  const plan = await planner.assertRecalculable('user1')
  assert.strictEqual(plan._id, 'plan1')
})

test('updateTask on expired plan is rejected before any update', async () => {
  reset(); makePlan(-1); makeTask('t1', -2)
  await assert.rejects(planner.updateTask('t1', 'user1', true),
    (e) => e.statusCode === 400 && /ended/.test(e.message))
  assert.deepStrictEqual(state.taskUpdates, [])
  assert.strictEqual(state.tasks[0].completed, false)
})

test('failed create (AI dates outside window) preserves the old plan', async () => {
  reset(); makePlan(10); makeTask('t1', 1)
  state.aiText = JSON.stringify([
    { date: dayStr(-3), title: 'Past task', type: 'read' },
    { date: dayStr(99), title: 'After exam', type: 'read' },
  ])
  await assert.rejects(
    planner.createPlan({ userId: 'user1', examName: 'New', examDate: dayStr(10), dailyTargetHours: 2 }),
    (e) => e.statusCode === 502 && /existing plan was kept/.test(e.message)
  )
  assert.deepStrictEqual(state.planDeletes, [])
  assert.deepStrictEqual(state.taskDeleteMany, [])
  assert.deepStrictEqual(state.planCreates, [])
  assert.strictEqual(state.plan._id, 'plan1')
  assert.strictEqual(state.tasks.length, 1)
})

test('successful create validates metadata, dedupes, then replaces old plan', async () => {
  reset(); makePlan(10); makeTask('t1', 1)
  const task = {
    date: dayStr(2), title: 'Read: Testing', type: 'read', topic: 'Testing',
    estimatedMins: 45, priority: 'high',
    metadata: { suggestedPages: 'Pages 1-20', evil: 'drop me', questionCount: 9999 },
  }
  state.aiText = JSON.stringify([task, { ...task }])
  const plan = await planner.createPlan({
    userId: 'user1', examName: 'B'.repeat(150), examDate: dayStr(10), dailyTargetHours: 2,
  })
  // Create before delete: no plan document is deleted, the existing
  // plan is updated in place after the new tasks are inserted, and
  // only the old task ids are removed.
  assert.deepStrictEqual(state.planCreates, [])
  assert.deepStrictEqual(state.planDeletes, [])
  assert.strictEqual(state.planUpdates.at(-1).fields.examName.length, 100)
  assert.deepStrictEqual(state.taskDeleteMany, [{ _id: { $in: ['t1'] } }])
  assert.strictEqual(state.taskInserts[0].length, 1)
  assert.deepStrictEqual(state.taskInserts[0][0].metadata,
    { suggestedPages: 'Pages 1-20', questionCount: 100 })
  assert.strictEqual(plan.expired, false)
})

test('recalculate reschedules overdue tasks and clears stuck critical health', async () => {
  reset(); makePlan(5)
  makeTask('done', -3, { completed: true })
  makeTask('overdue', -2, { title: 'Overdue task' })
  makeTask('today', 0, { title: 'Today task' })
  state.aiText = JSON.stringify([
    { date: dayStr(0), title: 'Today task', type: 'read' },
    { date: dayStr(1), title: 'Overdue task', type: 'read' },
    { date: dayStr(2), title: 'Today task', type: 'review' },
  ])
  const result = await planner.recalculatePlan('user1')
  assert.strictEqual(result.tasksScheduled, 2)
  // Every incomplete task sent to the AI was replaced, overdue
  // included, deleted by exact id after the new schedule inserted.
  assert.deepStrictEqual(state.taskDeleteMany,
    [{ _id: { $in: ['overdue', 'today'] }, planId: 'plan1', completed: false }])
  assert.strictEqual(result.tasksKeptUnchanged, 0)
  const inserted = state.taskInserts[0]
  assert.ok(inserted.every((t) => t.dateAssigned > dayDate(0)))
  // Completed history survives.
  assert.ok(state.tasks.some((t) => t._id === 'done'))
  const update = state.planUpdates.at(-1).fields
  assert.strictEqual(update.healthStatus, 'on_track')
  assert.strictEqual(update.recoveryMode, false)
  assert.strictEqual(update.recalcNeeded, false)
})

test('recalculate past the 200 cap keeps the extra tasks and says so', async () => {
  reset(); makePlan(30)
  for (let i = 0; i < 205; i++) {
    makeTask(`t${i}`, 1 + (i % 20), { title: `Task ${i}`, priority: i < 5 ? 'low' : 'medium' })
  }
  state.aiText = JSON.stringify([
    { date: dayStr(1), title: 'Rescheduled task', type: 'read' },
  ])
  const result = await planner.recalculatePlan('user1')
  // Only the 200 tasks sent to the AI are replaced; the other 5 are
  // kept exactly as scheduled instead of silently deleted.
  assert.strictEqual(result.tasksBefore, 200)
  assert.strictEqual(result.tasksKeptUnchanged, 5)
  assert.match(result.message, /5 lower priority tasks were kept/)
  assert.strictEqual(state.taskDeleteMany.length, 1)
  assert.strictEqual(state.taskDeleteMany[0]._id.$in.length, 200)
  const kept = state.tasks.filter((t) => /^t\d+$/.test(t._id))
  assert.strictEqual(kept.length, 5)
})

test('readiness endpoint returns null for expired plans, no stale percentage', async () => {
  reset(); makePlan(-1)
  // The frozen score stays in the plan summary as history; the
  // current-readiness endpoint must not report it as current state.
  assert.strictEqual(await planner.getReadinessScore('user1'), null)
  assert.deepStrictEqual(state.planUpdates, [])
})

test('validateAITasks enforces window, metadata shape, and dedupe', () => {
  const tasks = _test.validateAITasks([
    { date: dayStr(1), title: 'A', metadata: { suggestedPages: 'p1', junk: 1 } },
    { date: dayStr(1), title: 'a' },
    { date: dayStr(-1), title: 'Past' },
    { date: 'not-a-date', title: 'Bad' },
    { date: dayStr(2), title: '' },
  ], { fromStr: dayStr(0), toStr: dayStr(10) })
  assert.strictEqual(tasks.length, 1)
  assert.deepStrictEqual(tasks[0].metadata, { suggestedPages: 'p1' })
})
