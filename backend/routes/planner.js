const express        = require('express')
const { verifyToken } = require('../middleware/auth')
const { aiRoutes }    = require('../middleware/rateLimiter')
const plannerService  = require('../services/plannerService')
const quotaGuard      = require('../middleware/quotaGuard')
const router         = express.Router()

router.use(verifyToken)

// GET /api/planner/suggested-topics
router.get('/suggested-topics', async (req, res, next) => {
  try {
    const topics = await plannerService.getSuggestedTopics(req.user._id)
    res.json({ success: true, data: topics })
  } catch (err) { next(err) }
})

// GET /api/planner/mission (today's mission)
router.get('/mission', async (req, res, next) => {
  try {
    const mission = await plannerService.getTodaysMission(req.user._id)
    res.json({ success: true, data: mission })
  } catch (err) { next(err) }
})

// GET /api/planner/readiness
router.get('/readiness', async (req, res, next) => {
  try {
    const score = await plannerService.getReadinessScore(req.user._id)
    res.json({ success: true, data: { score } })
  } catch (err) { next(err) }
})

// GET /api/planner/plan
router.get('/plan', async (req, res, next) => {
  try {
    const plan = await plannerService.getPlan(req.user._id)
    if (!plan) return res.status(404).json({ success: false, error: 'No active plan' })
    res.json({ success: true, data: plan })
  } catch (err) { next(err) }
})

// POST /api/planner/plan
// Full input validation (including rejecting a past examDate) runs
// before quotaGuard, so a bad request never burns planner quota or AI.
const validatePlan = (req, res, next) => {
  try {
    plannerService.validatePlanInput(req.body || {})
    next()
  } catch (err) {
    res.status(err.statusCode || 400).json({ success: false, error: err.message })
  }
}

// Recalculate on an ended plan (or on exam day) is rejected before
// quotaGuard reserves a unit.
const requireRecalculablePlan = async (req, res, next) => {
  try {
    await plannerService.assertRecalculable(req.user._id)
    next()
  } catch (err) { next(err) }
}

router.post('/plan', aiRoutes, validatePlan, quotaGuard('planner'), async (req, res, next) => {
  try {
    const {
      examName, examDate, dailyTargetHours,
      weekdayHours, weekendHours,
      topics, sourceNotes,
    } = req.body || {}

    const plan = await plannerService.createPlan({
      userId: req.user._id,
      examName, examDate,
      dailyTargetHours: parseFloat(dailyTargetHours),
      weekdayHours: weekdayHours ? parseFloat(weekdayHours) : null,
      weekendHours: weekendHours ? parseFloat(weekendHours) : null,
      topics:      topics || [],
      sourceNotes: sourceNotes || [],
    })

    res.status(201).json({ success: true, data: plan })
  } catch (err) {
    await quotaGuard.refundIfEarly(req, err)
    next(err)
  }
})

// POST /api/planner/recalculate
router.post('/recalculate', aiRoutes, requireRecalculablePlan, quotaGuard('planner'), async (req, res, next) => {
  try {
    const result = await plannerService.recalculatePlan(req.user._id)
    if (result?.quotaRefund) {
      // Nothing to reschedule: no AI call was made, refund the unit.
      await quotaGuard.refund(req)
      delete result.quotaRefund
    }
    res.json({ success: true, data: result })
  } catch (err) {
    await quotaGuard.refundIfEarly(req, err)
    next(err)
  }
})

// PATCH /api/planner/tasks/:taskId/move - move an incomplete task to a day
router.patch('/tasks/:taskId/move', async (req, res, next) => {
  try {
    const task = await plannerService.moveTask(
      req.params.taskId, req.user._id, req.body?.date, req.body?.today)
    res.json({ success: true, data: task })
  } catch (err) { next(err) }
})

// PATCH /api/planner/tasks/:taskId
router.patch('/tasks/:taskId', async (req, res, next) => {
  try {
    const task = await plannerService.updateTask(
      req.params.taskId,
      req.user._id,
      req.body?.completed,
      req.body?.confidenceBefore,
      req.body?.confidenceAfter,
    )
    res.json({ success: true, data: task })
  } catch (err) { next(err) }
})

module.exports = router
