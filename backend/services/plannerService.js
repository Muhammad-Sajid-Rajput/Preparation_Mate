const { logger } = require('../utils/logger')
const mongoose = require('mongoose')
const { generateWithFallback } = require('./ai/geminiService')
const { PLANNER_MODEL } = require('../config/ai')
const StudyPlan  = require('../models/StudyPlan')
const Task       = require('../models/Task')
const Note       = require('../models/Note')
const TopicMastery = require('../models/TopicMastery')
const { delimitUntrusted, DATA_ONLY_INSTRUCTION } = require('../utils/promptData')
const { buildTopicHistory, filterLiveMasteries } = require('../utils/gapsHistory')

// Mastery rows for topics whose source notes still exist. Topics from
// deleted notes are history and must not move current readiness.
const liveMasteries = async (userId) => {
  const QuizResult = require('../models/QuizResult')
  const [masteries, quizResults, notes] = await Promise.all([
    TopicMastery.find({ userId }),
    QuizResult.find({ userId })
      .populate({ path: 'quizId', select: 'noteId questions.topic questions.correctIndex' })
      .sort({ completedAt: 1 }),
    Note.find({ userId }).select('_id').lean(),
  ])
  const { topicNoteIdsMap } = buildTopicHistory(quizResults)
  const existingNoteIds = new Set(notes.map(n => n._id.toString()))
  return filterLiveMasteries(masteries, topicNoteIdsMap, existingNoteIds)
}

const avgLiveMastery = async (userId) => {
  const mastery = await liveMasteries(userId)
  return mastery.length > 0
    ? mastery.reduce((sum, t) => sum + t.masteryScore, 0) / mastery.length
    : 50
}

// ─── HELPERS ────────────────────────────────────────────

// note title -> note id, as a Map (titles are user-controlled keys).
const buildNoteTitleMap = (notes) => new Map((notes || []).map((n) => [n.title, n._id]))

const getTodayStr = (now = new Date()) => now.toISOString().split('T')[0]

// Calendar-date (UTC) view of a stored examDate. A plan is expired only
// when its exam date is before today; the exam day itself stays active.
const dateStrOf = (value) => {
  const d = value instanceof Date ? value : new Date(value)
  return Number.isNaN(d.getTime()) ? null : d.toISOString().split('T')[0]
}

const isExamDatePast = (examDate, now = new Date()) => {
  const examStr = dateStrOf(examDate)
  return examStr !== null && examStr < getTodayStr(now)
}

const isPlanExpired = (plan, now = new Date()) =>
  Boolean(plan) && isExamDatePast(plan.examDate, now)

const isExamToday = (examDate, now = new Date()) =>
  dateStrOf(examDate) === getTodayStr(now)

// Whole calendar days from today to the exam, clamped at 0 so an expired
// plan can never surface a negative "days left".
const getDaysUntilExam = (examDate, now = new Date()) => {
  const examStr = dateStrOf(examDate)
  if (!examStr) return 0
  const diff = Math.round(
    (Date.parse(`${examStr}T00:00:00.000Z`) - Date.parse(`${getTodayStr(now)}T00:00:00.000Z`)) / 86400000
  )
  return Math.max(0, diff)
}

const httpError = (message, statusCode) =>
  Object.assign(new Error(message), { statusCode })

// One plan mutation (create or recalculate) per user at a time. Two
// concurrent creates used to delete each other's tasks mid-flight and
// leave an empty or half-replaced schedule. The guard is in-process,
// which matches the single-instance deploy constraint; the loser gets
// a 409 before any AI work, so its reserved quota unit is refunded.
const plannerMutationsInFlight = new Set()
const withPlannerLock = async (userId, fn) => {
  const key = String(userId)
  if (plannerMutationsInFlight.has(key)) {
    throw Object.assign(
      new Error('A plan update is already in progress. Please wait for it to finish.'),
      { statusCode: 409, refundQuota: true }
    )
  }
  plannerMutationsInFlight.add(key)
  try {
    return await fn()
  } finally {
    plannerMutationsInFlight.delete(key)
  }
}

// Recalculate sends at most this many incomplete tasks to the AI.
// Tasks past the cap are kept exactly as they are and reported in the
// response, never silently deleted with the rescheduled set.
const RECALC_TASK_CAP = 200

// Validates and normalizes create/edit input. Runs before quota and AI in
// the route, and again in createPlan so no caller can skip it.
const validatePlanInput = ({
  examName, examDate, dailyTargetHours, weekdayHours, weekendHours, topics, sourceNotes,
} = {}) => {
  if (typeof examName !== 'string' || !examName.trim())
    throw httpError('examName is required', 400)
  const examStr = dateStrOf(examDate)
  if (!examDate || !examStr)
    throw httpError('A valid examDate is required', 400)
  if (isExamDatePast(examDate))
    throw httpError('Exam date must not be in the past. Choose today or a future date.', 400)
  const daily = parseFloat(dailyTargetHours)
  if (!Number.isFinite(daily) || daily <= 0)
    throw httpError('dailyTargetHours must be a positive number', 400)
  const clampHours = (v) => {
    const n = parseFloat(v)
    return Number.isFinite(n) && n > 0 ? Math.min(16, Math.max(0.5, n)) : null
  }
  return {
    // StudyPlan.examName maxlength is 100; slice to match instead of
    // letting creation fail after the old plan has been deleted.
    examName: examName.trim().slice(0, 100),
    examDate: new Date(`${examStr}T00:00:00.000Z`),
    examDateStr: examStr,
    dailyTargetHours: clampHours(daily),
    weekdayHours: clampHours(weekdayHours),
    weekendHours: clampHours(weekendHours),
    topics: (Array.isArray(topics) ? topics : []).slice(0, 50)
      .filter((t) => t && typeof t.topic === 'string' && t.topic.trim())
      .map((t) => ({
        topic: t.topic.trim().slice(0, 200),
        priority: ['high', 'medium', 'low'].includes(String(t.priority).toLowerCase())
          ? String(t.priority).toLowerCase() : 'medium',
        hours: Math.min(100, Math.max(0.5, parseFloat(t.hours) || 1)),
        source: typeof t.source === 'string' ? t.source.slice(0, 200) : 'manual',
      })),
    sourceNotes: (() => {
      const ids = (Array.isArray(sourceNotes) ? sourceNotes : [])
        .filter((id) => typeof id === 'string' && id.trim()).slice(0, 20)
      // A malformed id would CastError in createPlan after quota was
      // reserved; reject it here, before quota and AI.
      if (ids.some((id) => !mongoose.Types.ObjectId.isValid(id)))
        throw httpError('sourceNotes must contain valid note ids.', 400)
      return ids
    })(),
  }
}

const PRIORITY_RANK = { high: 0, medium: 1, low: 2 }
const sortTasksByPriority = (tasks) => [...tasks].sort((a, b) =>
  (PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1)
  || String(a.type).localeCompare(String(b.type))
  || String(a.title).localeCompare(String(b.title)))

// Readiness with no tasks is defined (completion factor 0), never NaN.
const computeReadiness = ({ completedTasks, totalTasks, avgMastery, daysLeft, totalDays }) => {
  const completionFactor = totalTasks > 0 ? completedTasks / totalTasks : 0
  const masteryFactor = (Number.isFinite(avgMastery) ? avgMastery : 50) / 100
  const timeFactor = 1 - (Math.max(0, daysLeft) / Math.max(1, totalDays)) * 0.3
  const readiness = Math.round(
    (completionFactor * 0.5 + masteryFactor * 0.4 + timeFactor * 0.1) * 100
  )
  return Math.min(100, Math.max(0, readiness))
}

const parseAITasks = (raw) => {
  if (!raw) throw new Error('Empty response from AI.');
  
  // Find JSON array start and end boundaries
  const startIdx = raw.indexOf('[');
  const endIdx = raw.lastIndexOf(']');
  if (startIdx === -1 || endIdx === -1 || startIdx > endIdx) {
    throw new Error('Response is not a valid JSON array.');
  }
  
  let jsonStr = raw.substring(startIdx, endIdx + 1);
  
  // Strip potential trailing commas in JSON object/array items
  jsonStr = jsonStr.replace(/,\s*([\]}])/g, '$1');
  
  return JSON.parse(jsonStr);
};

const TASK_TYPES = ['read', 'quiz', 'review', 'manual']

// Only the metadata shape the Task model understands survives; anything
// else the AI invents is dropped before it can reach the database.
const sanitizeTaskMetadata = (metadata) => {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return {}
  const clean = {}
  if (typeof metadata.suggestedPages === 'string')
    clean.suggestedPages = metadata.suggestedPages.slice(0, 100)
  const questionCount = parseInt(metadata.questionCount)
  if (Number.isFinite(questionCount))
    clean.questionCount = Math.min(100, Math.max(1, questionCount))
  if (typeof metadata.difficulty === 'string')
    clean.difficulty = metadata.difficulty.slice(0, 50)
  return clean
}

// Keeps only well-formed tasks dated inside [fromStr, toStr] (inclusive,
// YYYY-MM-DD) and drops exact date+title duplicates.
const validateAITasks = (taskData, { fromStr = null, toStr = null } = {}) => {
  if (!Array.isArray(taskData)) return []
  const seen = new Set()
  return taskData.filter((t) => {
    if (typeof t?.title !== 'string' || !t.title.trim()) return false
    const dateStr = dateStrOf(t.date)
    if (!dateStr) return false
    if (fromStr && dateStr < fromStr) return false
    if (toStr && dateStr > toStr) return false
    const key = `${dateStr}|${t.title.trim().toLowerCase()}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }).slice(0, 500).map((t) => ({
    date: dateStrOf(t.date),
    title: t.title.trim().slice(0, 300),
    type: TASK_TYPES.includes(t.type) ? t.type : 'manual',
    topic: typeof t.topic === 'string' ? t.topic.slice(0, 200) : '',
    estimatedMins: Math.min(480, Math.max(5, parseInt(t.estimatedMins) || 30)),
    priority: ['high', 'medium', 'low'].includes(t.priority) ? t.priority : 'medium',
    sourceNoteTitle: typeof t.sourceNoteTitle === 'string' ? t.sourceNoteTitle.slice(0, 300) : null,
    metadata: sanitizeTaskMetadata(t.metadata),
    goal: typeof t.goal === 'string' ? t.goal.slice(0, 500) : '',
    whyThisMatters: typeof t.whyThisMatters === 'string' ? t.whyThisMatters.slice(0, 1000) : '',
    expectedImpact: typeof t.expectedImpact === 'string' ? t.expectedImpact.slice(0, 500) : '',
  }))
}

// ─── GET SUGGESTED TOPICS ───────────────────────────────

exports.getSuggestedTopics = async (userId) => {
  const [notes, live] = await Promise.all([
    Note.find({ userId, processingStatus: 'ready' })
      .select('title extractedTopics'),
    liveMasteries(userId),
  ])
  // Weak topics from deleted notes are history, not plan material.
  const weakTopics = live.filter(t => t.weakFlag)
    .sort((a, b) => a.masteryScore - b.masteryScore)

  const weakNames = new Set(weakTopics.map(t => t.topic))

  const noteTopics = notes.flatMap(n =>
    (n.extractedTopics || []).map(topic => ({
      topic,
      source:     n.title,
      sourceId:   n._id.toString(),
      priority:   weakNames.has(topic) ? 'high' : 'medium',
      hours:      weakNames.has(topic) ? 2 : 1,
      isWeak:     weakNames.has(topic),
      mastery:    weakTopics.find(w => w.topic === topic)?.masteryScore ?? null,
    }))
  )

  const weakSuggestions = weakTopics.map(t => ({
    topic:     t.topic,
    source:    'Knowledge Gaps',
    sourceId:  null,
    priority:  'high',
    hours:     2,
    isWeak:    true,
    mastery:   t.masteryScore,
  }))

  // Merge: weak topics first, deduplicated
  const seen = new Set()
  const merged = [...weakSuggestions, ...noteTopics].filter(t => {
    if (seen.has(t.topic)) return false
    seen.add(t.topic)
    return true
  })

  return merged.slice(0, 25)
}

// ─── CREATE PLAN ────────────────────────────────────────

exports.createPlan = async (input) =>
  withPlannerLock(input?.userId, () => createPlanLocked(input))

const createPlanLocked = async (input) => {
  const { userId } = input
  // All input validation happens before the AI call and long before the
  // existing plan is touched, so a bad request cannot destroy it.
  const {
    examName, examDate, examDateStr, dailyTargetHours,
    weekdayHours, weekendHours, topics, sourceNotes,
  } = validatePlanInput(input)
  const daysAvailable = Math.min(365, Math.max(1, getDaysUntilExam(examDate)))
  const today = new Date()
  today.setHours(0,0,0,0)
  const todayStr = getTodayStr()
  // Exam today: tasks can only go on today. Otherwise start tomorrow.
  const startStr = examDateStr === todayStr
    ? todayStr
    : getTodayStr(new Date(Date.now() + 86400000))

  // Fetch note details for task generation
  const noteIds = (sourceNotes || []).filter(Boolean)
  const notes = noteIds.length > 0
    ? await Note.find({ _id: { $in: noteIds }, userId })
        .select('title extractedTopics pageCount')
    : []

  const topicList = (topics || [])
    .map(t => `- ${t.topic} (Priority: ${t.priority}, Est. ${t.hours}h, Source: ${t.source || 'manual'})`)
    .join('\n')

  const noteList = notes.slice(0, 20)
    .map(n => `- "${String(n.title || '').slice(0, 200)}" (${n.pageCount || '?'} pages, topics: ${(n.extractedTopics || []).slice(0, 10).map((t) => String(t).slice(0, 100)).join(', ')})`)
    .join('\n')

  const prompt = `
You are a study planner for learners in any field and at any level, for example school, university, medicine, law, business, engineering, arts, or professional certification.
Generate a complete day-by-day task schedule.

EXAM NAME (data block below):\n${delimitUntrusted('exam name', examName)}
EXAM DATE: ${new Date(examDate).toISOString().split('T')[0]}
TODAY: ${today.toISOString().split('T')[0]}
DAYS AVAILABLE: ${daysAvailable}
DAILY STUDY HOURS: ${dailyTargetHours}h

${DATA_ONLY_INSTRUCTION}
${notes.length > 0 ? delimitUntrusted('uploaded notes list', noteList) : ''}
${topics?.length > 0 ? delimitUntrusted('topics to cover', topicList) : ''}

Generate a structured daily plan with SPECIFIC TASKS of these types:
- "read": Reading a note or section (title: "Read: [Note Title]")
- "quiz": Practice quiz on a topic (title: "Quiz: [Topic]")
- "review": Review mistakes/weak areas (title: "Review: [Topic]")
- "manual": Any other study activity

Each day should have 2-4 tasks. Mix types for variety.
Last 2 days before exam: only "review" type tasks.

Return ONLY a valid JSON array:
[
  {
    "date": "YYYY-MM-DD",
    "title": "Read: Chapter 1",
    "type": "read",
    "topic": "Topic name from the plan",
    "estimatedMins": 45,
    "priority": "high",
    "sourceNoteTitle": "Title of the source note",
    "metadata": {
      "suggestedPages": "Pages 1-20"
    },
    "goal": "Improve understanding of this topic",
    "whyThisMatters": "Explain in one sentence why this task matters for the exam, without inventing statistics.",
    "expectedImpact": "Describe the expected benefit qualitatively, without invented percentages or scores."
  }
]

Rules:
- Start from ${startStr}, never schedule after the exam date ${examDateStr}
- Respect daily hour limit (estimatedMins per day total)
- High priority topics get more tasks
- Alternate read → quiz → review for each topic
- Return ONLY the JSON array, no markdown
- Never invent percentages, exam weights, mastery scores, or readiness gains; the app computes real progress from completed tasks
`

  let taskData = []

  try {
    const { text: raw } = await generateWithFallback(
      prompt, {
        modelOverride: PLANNER_MODEL,
        maxOutputTokens: 8192,
        userId,
        endpoint: '/planner/create',
        feature: 'planner'
      }
    )
    taskData = parseAITasks(raw)
  } catch (err) {
    throw Object.assign(
      new Error(`Could not generate study plan. Please try again. Details: ${err.message}`),
      { statusCode: 500 }
    )
  }

  // AI dates must land inside the plan window; metadata is sanitized.
  taskData = validateAITasks(taskData, { fromStr: startStr, toStr: examDateStr })
  if (taskData.length === 0) {
    throw Object.assign(new Error('AI returned no valid tasks. Your existing plan was kept.'), { statusCode: 502 })
  }

  // Match note IDs to tasks. Titles are user-controlled, so this is a
  // Map: a note titled __proto__ must resolve to its own id, not to
  // Object.prototype.
  const noteMap = buildNoteTitleMap(notes)

  const planFields = {
    userId, examName,
    examDate,
    dailyTargetHours,
    weekdayHours: weekdayHours || null,
    weekendHours: weekendHours || null,
    status: 'active',
    healthStatus: 'on_track',
    recoveryMode: false,
    readinessScore: 0,
  }
  const taskDocs = taskData.map(t => ({
    userId,
    title:           t.title,
    type:            t.type,
    topic:           t.topic,
    dateAssigned:    new Date(`${t.date}T00:00:00.000Z`),
    estimatedMins:   t.estimatedMins,
    priority:        t.priority,
    completed:       false,
    sourceNoteTitle: t.sourceNoteTitle,
    sourceNoteId:    t.sourceNoteTitle ? noteMap.get(t.sourceNoteTitle) || null : null,
    metadata:        t.metadata,
    goal:            t.goal,
    whyThisMatters:  t.whyThisMatters,
    expectedImpact:  t.expectedImpact,
  }))

  // Validate the exact documents that will be written (examName length,
  // task enums, dates) while the existing plan is still intact. Only
  // after every check passes is the old plan replaced.
  try {
    await new StudyPlan(planFields).validate()
    for (const doc of taskDocs) await new Task(doc).validate()
  } catch (err) {
    throw Object.assign(
      new Error(`Generated plan failed validation. Your existing plan was kept. Details: ${err.message}`),
      { statusCode: 502 }
    )
  }

  // Create before delete, so a failure can never lose the old
  // schedule. StudyPlan.userId is unique, so a second plan document
  // cannot exist beside the old one; instead the new tasks are
  // inserted under the existing plan first, the plan fields are then
  // updated in place, and only then are the old tasks (captured by
  // id before the insert) deleted. Any failure before the delete
  // leaves the old schedule intact, with the new tasks rolled back.
  // A failure in the final delete leaves duplicates, never a loss.
  // (A multi-document transaction would need a replica set, which a
  // standalone MongoDB does not provide; this ordering gives the
  // same no-loss guarantee on either topology.)
  const existing = await StudyPlan.findOne({ userId })
  let plan
  if (existing) {
    const oldTaskIds = (await Task.find({ planId: existing._id }).select('_id').lean())
      .map((t) => t._id)
    const inserted = await Task.insertMany(
      taskDocs.map(doc => ({ ...doc, planId: existing._id })))
    try {
      plan = await StudyPlan.findOneAndUpdate(
        { _id: existing._id, userId },
        { $set: { ...planFields, recalcNeeded: false, lastHealthCheck: null, createdAt: new Date() } },
        { returnDocument: 'after', runValidators: true }
      )
      if (!plan) throw new Error('Existing plan disappeared during replacement')
    } catch (err) {
      await Task.deleteMany({ _id: { $in: inserted.map((t) => t._id) } }).catch(() => {})
      throw err
    }
    await Task.deleteMany({ _id: { $in: oldTaskIds } }).catch((err) =>
      logger.error('planner_service_log', { message: '[planner] old task cleanup after plan replace failed:', error: err.message }))
  } else {
    try {
      plan = await StudyPlan.create(planFields)
    } catch (err) {
      // A create on another instance won the unique-userId race.
      if (err.code === 11000) {
        throw Object.assign(
          new Error('A plan was just created. Please refresh and try again.'),
          { statusCode: 409 })
      }
      throw err
    }
    try {
      await Task.insertMany(taskDocs.map(doc => ({ ...doc, planId: plan._id })))
    } catch (err) {
      await StudyPlan.findByIdAndDelete(plan._id).catch(() => {})
      throw err
    }
  }

  const allTasks = await Task.find({ planId: plan._id })
    .sort({ dateAssigned: 1 })

  // Return formatted fields
  const formattedTasks = allTasks.map(t => ({
    ...t.toObject(),
    id: t._id.toString(),
    date: t.dateAssigned,
  }))

  return {
    ...plan.toObject(),
    expired: false,
    examToday: isExamToday(plan.examDate),
    tasks: formattedTasks,
  }
}

// ─── GET PLAN WITH HEALTH ────────────────────────────────

exports.getPlan = async (userId) => {
  const plan = await StudyPlan.findOne({ userId, status: 'active' })
  if (!plan) return null

  const tasks = await Task.find({ planId: plan._id })
    .sort({ dateAssigned: 1 })

  const today = new Date()
  today.setHours(0,0,0,0)
  const todayStr = today.toISOString().split('T')[0]

  // Health calculation
  const pastTasks = tasks.filter(
    t => new Date(t.dateAssigned) < today
  )
  const overdueTasks = pastTasks.filter(t => !t.completed)
  const overduePct = pastTasks.length > 0
    ? overdueTasks.length / pastTasks.length
    : 0

  const totalTasks     = tasks.length
  const completedTasks = tasks.filter(t => t.completed).length
  const progressPct    = totalTasks > 0
    ? Math.round((completedTasks / totalTasks) * 100)
    : 0

  const daysUntilExam = getDaysUntilExam(plan.examDate)

  // Expired plans are read-only history: frozen readiness, no health or
  // recovery recomputation, no DB writes, days clamped to 0.
  if (isPlanExpired(plan)) {
    return buildPlanResponse(
      plan, tasks, today, todayStr,
      progressPct, overdueTasks.length, plan.healthStatus,
      0, false, plan.readinessScore || 0, 0,
      { expired: true, recoveryMode: false }
    )
  }

  // 1. Determine Health Status
  let healthStatus = 'on_track'
  if (overduePct >= 0.20) healthStatus = 'critical'
  else if (overduePct >= 0.10) healthStatus = 'falling_behind'

  // 2. Determine Recovery Mode
  let recoveryMode = plan.recoveryMode || false
  if (healthStatus === 'critical') {
    recoveryMode = true
  } else if (overduePct === 0) {
    recoveryMode = false
  }

  // 3. Compute Readiness Score (Completion 50% + Mastery 40% + Time progress 10%)
  // Mastery counts only topics from notes that still exist.
  const avgMastery = await avgLiveMastery(userId)
  const daysLeft     = Math.max(0, daysUntilExam)
  const totalDays    = Math.max(1, daysUntilExam +
    Math.ceil((new Date() - new Date(plan.createdAt)) / 86400000))
  const currentReadiness = computeReadiness({
    completedTasks, totalTasks, avgMastery, daysLeft, totalDays,
  })

  // 4. Compute Potential Increase if today's tasks are completed
  const todayTasks = tasks.filter(
    t => t.dateAssigned.toISOString().split('T')[0] === todayStr
  )
  const todayIncompleteCount = todayTasks.filter(t => !t.completed).length
  const hypotheticalReadiness = computeReadiness({
    completedTasks: completedTasks + todayIncompleteCount,
    totalTasks, avgMastery, daysLeft, totalDays,
  })
  const potentialIncrease = Math.max(0, hypotheticalReadiness - currentReadiness)

  // Update health status, recoveryMode, readinessScore in DB if changed
  if (
    healthStatus !== plan.healthStatus ||
    recoveryMode !== plan.recoveryMode ||
    currentReadiness !== plan.readinessScore
  ) {
    await StudyPlan.findByIdAndUpdate(plan._id, {
      healthStatus,
      recoveryMode,
      readinessScore: currentReadiness,
      lastHealthCheck: new Date(),
      recalcNeeded: healthStatus === 'critical',
    })
  }

  // No AI work in a GET: meta.recalcNeeded tells the client to offer the
  // explicit, quota-counted POST /planner/recalculate instead.

  return buildPlanResponse(
    plan, tasks, today, todayStr,
    progressPct, overdueTasks.length, healthStatus,
    daysUntilExam, false, currentReadiness, potentialIncrease,
    { expired: false, recoveryMode }
  )
}

const buildPlanResponse = (
  plan, tasks, today, todayStr,
  progressPct, overdueCount, healthStatus,
  daysUntilExam, wasAutoRecalculated,
  readinessScore = 0, potentialIncrease = 0,
  { expired = false, recoveryMode = false } = {}
) => {
  const totalTasks     = tasks.length
  const completedTasks = tasks.filter(t => t.completed).length

  const todayTasks = tasks.filter(
    t => t.dateAssigned.toISOString().split('T')[0] === todayStr
  )
  const tomorrowStr = new Date(today.getTime() + 86400000)
    .toISOString().split('T')[0]
  const tomorrowTasks = tasks.filter(
    t => t.dateAssigned.toISOString().split('T')[0] === tomorrowStr
  )

  const todayEstimatedMins = todayTasks.reduce(
    (sum, t) => sum + (t.estimatedMins || 30), 0
  )

  const formattedTasks = tasks.map(t => ({
    ...t.toObject(),
    id: t._id.toString(),
    date: t.dateAssigned,
  }))

  const examToday = !expired && isExamToday(plan.examDate)
  const frozenReadiness = expired
    ? (plan.readinessScore || 0)
    : (Number.isFinite(readinessScore) ? readinessScore : (plan.readinessScore || 0))
  return {
    ...plan.toObject(),
    // Derived status: an expired plan reports 'expired' without a DB
    // migration or a write on every GET.
    status: expired ? 'expired' : plan.status,
    expired,
    examToday,
    tasks: formattedTasks,
    readinessScore: frozenReadiness,
    recoveryMode: expired ? false : recoveryMode,
    summary: expired ? {
      ended: true,
      targetDate: plan.examDate,
      completedTasks,
      totalTasks,
      progressPct,
      readinessScore: frozenReadiness,
    } : null,
    meta: {
      totalTasks,
      completedTasks,
      overdueTasks:   overdueCount,
      progressPct,
      daysUntilExam:  Math.max(0, daysUntilExam),
      daysLeft:       Math.max(0, daysUntilExam),
      expired,
      examToday,
      healthStatus,
      recalcNeeded:   !expired && healthStatus === 'critical',
      wasAutoRecalculated,
      todayTasks:     expired ? 0 : todayTasks.length,
      todayEstimatedMins: expired ? 0 : todayEstimatedMins,
      tomorrowTasks:  expired ? 0 : tomorrowTasks.length,
      readinessScore: frozenReadiness,
      potentialIncrease: expired ? 0 : potentialIncrease,
      recoveryMode: expired ? false : recoveryMode,
    }
  }
}

// ─── GET TODAY'S MISSION ────────────────────────────────

exports.getTodaysMission = async (userId) => {
  const plan = await StudyPlan.findOne({ userId, status: 'active' })
  if (!plan) return null

  if (isPlanExpired(plan)) {
    const allTasks = await Task.find({ planId: plan._id })
    return {
      examName:   plan.examName,
      examDate:   plan.examDate,
      expired:    true,
      examToday:  false,
      daysLeft:   0,
      tasks:      [],
      totalMins:  0,
      completedCount: 0,
      totalCount:     0,
      allDone:        false,
      summary: {
        ended: true,
        targetDate: plan.examDate,
        completedTasks: allTasks.filter(t => t.completed).length,
        totalTasks: allTasks.length,
        readinessScore: plan.readinessScore || 0,
      },
    }
  }

  const todayStr = new Date().toISOString().split('T')[0]
  const found = await Task.find({
    planId: plan._id,
    dateAssigned: {
      $gte: new Date(todayStr + 'T00:00:00.000Z'),
      $lt:  new Date(todayStr + 'T23:59:59.999Z'),
    },
  })
  // High priority first; a Mongo sort on the string would be alphabetical.
  const tasks = sortTasksByPriority(found)

  const totalMins    = tasks.reduce((s, t) => s + (t.estimatedMins || 30), 0)
  const completedNow = tasks.filter(t => t.completed).length

  const formattedTasks = tasks.map(t => ({
    ...t.toObject(),
    id: t._id.toString(),
    date: t.dateAssigned,
  }))

  return {
    examName:   plan.examName,
    examDate:   plan.examDate,
    expired:    false,
    examToday:  isExamToday(plan.examDate),
    daysLeft:   Math.max(0, getDaysUntilExam(plan.examDate)),
    tasks:      formattedTasks,
    totalMins,
    completedCount: completedNow,
    totalCount:     tasks.length,
    allDone:        tasks.length > 0 && completedNow === tasks.length,
  }
}

// ─── RECALCULATE PLAN ────────────────────────────────────

// Pre-quota guard: the route runs this before quotaGuard so clicking
// Recalculate on an ended plan cannot burn planner quota for a 400.
exports.assertRecalculable = async (userId) => {
  const plan = await StudyPlan.findOne({ userId, status: 'active' })
  if (!plan) throw httpError('No active plan.', 404)
  if (isPlanExpired(plan))
    throw httpError('This plan has ended. Create a new plan to keep studying.', 400)
  if (isExamToday(plan.examDate))
    throw httpError('Your exam is today. There are no days left to reschedule into.', 400)
  return plan
}

exports.recalculatePlan = async (userId) =>
  withPlannerLock(userId, () => recalculatePlanLocked(userId))

const recalculatePlanLocked = async (userId) => {
  const plan = await exports.assertRecalculable(userId)

  const today = new Date()
  today.setHours(0,0,0,0)
  const daysLeft = getDaysUntilExam(plan.examDate)

  // Every incomplete task is rescheduled, overdue ones included. The old
  // query only took today onwards, so overdue tasks stayed overdue and
  // health stayed critical no matter how often the user recalculated.
  const incompleteTasks = await Task.find({
    planId: plan._id, completed: false,
  })

  if (incompleteTasks.length === 0) {
    await StudyPlan.findByIdAndUpdate(plan._id, {
      healthStatus: 'on_track',
      recoveryMode: false,
      recalcNeeded: false,
      lastHealthCheck: new Date(),
    })
    // No AI call is made on this path, so the route refunds the
    // reserved planner unit instead of burning it for a no-op.
    return { message: 'All tasks are complete.', isTight: false, quotaRefund: true }
  }

  const weakTopics = (await liveMasteries(userId))
    .filter(t => t.weakFlag)
    .sort((a, b) => a.masteryScore - b.masteryScore).slice(0, 5)
  const weakNames = weakTopics.slice(0, 5).map(t => String(t.topic || '').slice(0, 100))

  const totalMinsNeeded = incompleteTasks.reduce(
    (s, t) => s + (t.estimatedMins || 30), 0
  )
  const totalMinsAvailable = daysLeft * plan.dailyTargetHours * 60
  const isTight = totalMinsNeeded > totalMinsAvailable

  // One line per incomplete task, overdue first, so nothing is silently
  // dropped by topic deduplication. Past RECALC_TASK_CAP, only the
  // first cap-many tasks (overdue and high priority first) are sent
  // to the AI and replaced; the rest stay exactly as they are and are
  // counted in the response. They used to be deleted with the rest.
  const sortedIncomplete = sortTasksByPriority(incompleteTasks)
    .sort((a, b) => (dateStrOf(a.dateAssigned) < getTodayStr() ? 0 : 1)
      - (dateStrOf(b.dateAssigned) < getTodayStr() ? 0 : 1))
  const tasksToReschedule = sortedIncomplete.slice(0, RECALC_TASK_CAP)
  const tasksKeptUnchanged = sortedIncomplete.length - tasksToReschedule.length
  const taskSummary = tasksToReschedule.map(t => ({
    title:    String(t.title || '').slice(0, 300),
    topic:    String(t.topic || t.title || '').slice(0, 200),
    type:     t.type,
    mins:     t.estimatedMins || 30,
    priority: weakNames.includes(t.topic) ? 'high' : t.priority,
    overdue:  dateStrOf(t.dateAssigned) < getTodayStr(),
  }))

  const tomorrow = new Date(today.getTime() + 86400000)
  const tomorrowStr = getTodayStr(tomorrow)
  const examDateStr = dateStrOf(plan.examDate)

  const prompt = `
You are a study planner. Reschedule incomplete study tasks.

EXAM NAME (data block below):\n${delimitUntrusted('exam name', plan.examName)}
EXAM DATE: ${new Date(plan.examDate).toISOString().split('T')[0]}
TODAY: ${today.toISOString().split('T')[0]}
DAYS LEFT: ${daysLeft}
DAILY HOURS: ${plan.dailyTargetHours}h
TIME TIGHT: ${isTight ? 'YES' : 'NO'}
RECOVERY MODE ACTIVATED: ${plan.recoveryMode ? 'YES' : 'NO'}

${plan.recoveryMode ? 'CRITICAL: Recovery Mode is active because the learner has missed multiple study days. Please compress the remaining schedule, prioritize weak topics, remove low-value review sessions, and focus strictly on high-impact concepts to guide them back to exam readiness.' : ''}

${DATA_ONLY_INSTRUCTION}
${delimitUntrusted('weak topics', weakNames.join(', ') || 'none')}

TASKS TO RESCHEDULE (overdue tasks must be moved into the remaining days, not dropped):
${delimitUntrusted('tasks to reschedule', taskSummary.map(t => `- ${t.title} [${t.topic}] (${t.type}, ${t.mins}min, ${t.priority}${t.overdue ? ', overdue' : ''})`).join('\n'))}

Return ONLY a JSON array starting from ${tomorrowStr}:
[
  {
    "date": "YYYY-MM-DD",
    "title": "Task title",
    "type": "read|quiz|review|manual",
    "topic": "Topic name",
    "estimatedMins": 30,
    "priority": "high|medium|low",
    "goal": "Improve understanding of this topic",
    "whyThisMatters": "Explain in one sentence why this task matters for the exam, without inventing statistics.",
    "expectedImpact": "Describe the expected benefit qualitatively, without invented percentages or scores."
  }
]

Rules:
- Never schedule on or before today, and never after the exam date ${examDateStr}
- Max ${plan.dailyTargetHours}h per day total
- Last 2 days: review only
- If tight or in recovery mode: drop low priority, focus on high and weak topics
- Return ONLY the JSON array, no markdown
- Never invent percentages, exam weights, mastery scores, or readiness gains
`

  let newTaskData = []

  try {
    const { text: raw } = await generateWithFallback(
      prompt, {
        modelOverride: PLANNER_MODEL,
        maxOutputTokens: 8192,
        userId,
        endpoint: '/planner/recalculate',
        feature: 'planner'
      }
    )
    newTaskData = parseAITasks(raw)
  } catch (err) {
    throw Object.assign(
      new Error(`Recalculation failed. Details: ${err.message}`),
      { statusCode: 500 }
    )
  }

  newTaskData = validateAITasks(newTaskData, { fromStr: tomorrowStr, toStr: examDateStr })
  if (newTaskData.length === 0) {
    throw Object.assign(new Error('AI returned no valid tasks. Your existing schedule was kept.'), { statusCode: 502 })
  }

  // Fetch note IDs to link source notes for rescheduled tasks
  const notes = await Note.find({ userId }).select('title extractedTopics')
  const getNoteForTopic = (topicName) => {
    if (!topicName) return { id: null, title: null };
    const matchingNote = notes.find(n =>
      (n.extractedTopics || []).some(t => t.toLowerCase() === topicName.toLowerCase())
    );
    return matchingNote
      ? { id: matchingNote._id, title: matchingNote.title }
      : { id: null, title: null };
  };

  const newTaskDocs = newTaskData.map(t => {
    const noteRef = getNoteForTopic(t.topic);
    return {
      planId:        plan._id,
      userId,
      title:         t.title,
      type:          t.type,
      topic:         t.topic,
      dateAssigned:  new Date(`${t.date}T00:00:00.000Z`),
      estimatedMins: t.estimatedMins,
      priority:      t.priority,
      completed:     false,
      sourceNoteId:    noteRef.id,
      sourceNoteTitle: t.sourceNoteTitle || noteRef.title,
      metadata:        t.metadata,
      goal:            t.goal,
      whyThisMatters:  t.whyThisMatters,
      expectedImpact:  t.expectedImpact,
    };
  })

  // Validate, then insert the replacement schedule before deleting
  // anything: an insert failure keeps the old schedule, and the
  // delete that follows removes only the exact tasks that were sent
  // to the AI (overdue, today, and future), never the ones past the
  // cap and never a task completed or added in the meantime. A
  // delete failure leaves duplicates, never a loss.
  for (const doc of newTaskDocs) await new Task(doc).validate()
  await Task.insertMany(newTaskDocs)
  await Task.deleteMany({
    _id: { $in: tasksToReschedule.map((t) => t._id) },
    planId: plan._id, completed: false,
  }).catch((err) =>
    logger.error('planner_service_log', { message: '[planner] old task cleanup after recalculate failed:', error: err.message }))

  await StudyPlan.findByIdAndUpdate(plan._id, {
    healthStatus: 'on_track',
    recoveryMode: false,
    recalcNeeded: false,
    lastHealthCheck: new Date(),
  })

  const outcome = isTight ? 'tight' : 'ok'
  const keptNote = tasksKeptUnchanged > 0
    ? ` ${tasksKeptUnchanged} lower priority task${tasksKeptUnchanged === 1 ? ' was' : 's were'} kept as scheduled, because only ${RECALC_TASK_CAP} tasks can be rescheduled at once.`
    : ''
  return {
    message: (isTight
      ? `Schedule compressed. Focused on ${weakNames.slice(0,3).join(', ') || 'priority topics'}.`
      : `Rescheduled ${newTaskData.length} tasks across ${daysLeft} days. Back on track.`) + keptNote,
    isTight,
    tasksScheduled: newTaskData.length,
    tasksBefore: tasksToReschedule.length,
    tasksKeptUnchanged,
    outcome,
  }
}

// ─── UPDATE TASK ─────────────────────────────────────────

exports.updateTask = async (taskId, userId, completed, confidenceBefore = null, confidenceAfter = null) => {
  if (typeof completed !== 'boolean')
    throw httpError('completed must be a boolean', 400)

  // Ended plans are read-only: reject before any update or streak credit.
  const currentTask = await Task.findOne({ _id: taskId, userId })
  if (!currentTask) throw httpError('Task not found.', 404)
  const plan = await StudyPlan.findOne({ _id: currentTask.planId, userId })
  if (isPlanExpired(plan))
    throw httpError('This plan has ended. Its tasks can no longer be changed.', 400)

  const updateFields = { completed, completedAt: completed ? new Date() : null };

  for (const v of [confidenceBefore, confidenceAfter]) {
    if (v !== null && v !== undefined && (!Number.isInteger(Number(v)) || Number(v) < 1 || Number(v) > 5))
      throw httpError('Confidence must be a whole number from 1 to 5', 400)
  }
  if (confidenceBefore !== null && confidenceBefore !== undefined) {
    updateFields.confidenceBefore = Number(confidenceBefore);
  }
  if (confidenceAfter !== null && confidenceAfter !== undefined) {
    updateFields.confidenceAfter = Number(confidenceAfter);
    const beforeVal = (confidenceBefore !== null && confidenceBefore !== undefined)
      ? Number(confidenceBefore)
      : currentTask?.confidenceBefore;
    updateFields.confidenceGain = typeof beforeVal === 'number'
      ? Number(confidenceAfter) - beforeVal : null;
  }

  const task = await Task.findOneAndUpdate(
    { _id: taskId, userId },
    updateFields,
    { returnDocument: 'after' }
  )
  if (!task) throw Object.assign(
    new Error('Task not found.'), { statusCode: 404 }
  )

  // Update study streak and activity days on completion.
  if (completed) {
    const User = require('../models/User')
    await User.recordActivityFor(userId).catch(() => {})
  }

  // Return task formatted with id and date
  return {
    ...task.toObject(),
    id: task._id.toString(),
    date: task.dateAssigned,
  }
}

// ─── READINESS SCORE ─────────────────────────────────────

exports.getReadinessScore = async (userId) => {
  const plan = await StudyPlan.findOne({ userId, status: 'active' })
  // No active plan, or the plan has ended: there is no current
  // readiness to report. The ended plan keeps its frozen score in
  // the plan summary as history; this endpoint returns null so
  // current-state surfaces never show a stale percentage.
  if (!plan || isPlanExpired(plan)) return null

  const tasks = await Task.find({ planId: plan._id })
  const avgMastery = await avgLiveMastery(userId)

  const score = computeReadiness({
    completedTasks: tasks.filter(t => t.completed).length,
    totalTasks: tasks.length,
    avgMastery,
    daysLeft: Math.max(0, getDaysUntilExam(plan.examDate)),
    totalDays: Math.max(1, getDaysUntilExam(plan.examDate) +
      Math.ceil((new Date() - new Date(plan.createdAt)) / 86400000)),
  })

  await StudyPlan.findByIdAndUpdate(plan._id, { readinessScore: score })

  return score
}

exports.validatePlanInput = validatePlanInput

// Exported for unit tests.
exports._test = {
  dateStrOf, isExamDatePast, isPlanExpired, isExamToday, getDaysUntilExam,
  validatePlanInput, validateAITasks, sanitizeTaskMetadata,
  sortTasksByPriority, computeReadiness, buildNoteTitleMap,
  withPlannerLock, RECALC_TASK_CAP,
}

// Move one incomplete task to a chosen day (overdue rescue). Dates are
// local YYYY-MM-DD strings from the client; stored at UTC midnight like
// generated tasks. Never into the past, never past the exam date.
exports.validateMoveDate = (dateStr, todayStr, examDateStr) => {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return 'Date must be YYYY-MM-DD'
  const d = new Date(`${dateStr}T00:00:00.000Z`)
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== dateStr) return 'Invalid date'
  if (todayStr && dateStr < todayStr) return 'Cannot move a task into the past'
  if (examDateStr && dateStr > examDateStr) return 'Cannot move a task past the exam date'
  return null
}

exports.moveTask = async (taskId, userId, dateStr, todayStr) => {
  const task = await Task.findOne({ _id: taskId, userId })
  if (!task) throw httpError('Task not found.', 404)
  if (task.completed) throw httpError('A completed task cannot be moved.', 400)
  const plan = await StudyPlan.findOne({ _id: task.planId, userId })
  if (isPlanExpired(plan)) throw httpError('This plan has ended. Its tasks can no longer be changed.', 400)
  const examDateStr = plan?.examDate ? new Date(plan.examDate).toISOString().slice(0, 10) : null
  const err = exports.validateMoveDate(dateStr, todayStr, examDateStr)
  if (err) throw httpError(err, 400)
  const updated = await Task.findOneAndUpdate(
    { _id: taskId, userId, completed: false },
    { $set: { dateAssigned: new Date(`${dateStr}T00:00:00.000Z`) } },
    { returnDocument: 'after' }
  )
  if (!updated) throw httpError('Task not found.', 404)
  return { ...updated.toObject(), id: updated._id.toString(), date: updated.dateAssigned }
}
