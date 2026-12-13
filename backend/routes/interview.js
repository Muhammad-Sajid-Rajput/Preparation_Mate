const express = require('express')
const mongoose = require('mongoose')
const InterviewSession = require('../models/InterviewSession')
const interviewService = require('../services/interviewService')
const { verifyToken } = require('../middleware/auth')
const quotaGuard = require('../middleware/quotaGuard')
const { aiRoutes } = require('../middleware/rateLimiter')
const router = express.Router()

router.use(verifyToken)

// POST /api/career/interview/setup
// Runs before quotaGuard: invalid role/level/count must 400 without
// reserving quota or calling the AI. Normalizes experienceLevel to the
// lowercase backend contract (frontend may send 'Entry'/'Mid'/'Senior').
const validateSetup = (req, res, next) => {
  try {
    const normalized = interviewService.validateSetupInput(req.body || {})
    req.body = { ...(req.body || {}), ...normalized }
    next()
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, error: err.message })
  }
}
const validateEvaluate = (req, res, next) => {
  const { sessionId, questionId, answerText } = req.body || {}
  if (typeof sessionId !== 'string' || !mongoose.Types.ObjectId.isValid(sessionId)
      || typeof questionId !== 'string' || !mongoose.Types.ObjectId.isValid(questionId)
      || typeof answerText !== 'string' || !answerText.trim() || answerText.length > 8000)
    return res.status(400).json({ success: false, error: 'SessionId, questionId and answerText are required' })
  next()
}

router.post('/setup', aiRoutes, validateSetup, quotaGuard('interview'), async (req, res, next) => {
  try {
    const session = await interviewService.setupInterview(req.user._id, req.body)
    res.status(201).json({ success: true, data: session })
  } catch (err) {
    await quotaGuard.refundIfEarly(req, err)
    next(err)
  }
})

// POST /api/career/interview/evaluate
router.post('/evaluate', aiRoutes, validateEvaluate, quotaGuard('interview'), async (req, res, next) => {
  try {
    const { sessionId, questionId, answerText } = req.body || {}
    const result = await interviewService.evaluateAnswer(req.user._id, sessionId, questionId, answerText)
    res.json({ success: true, data: result })
  } catch (err) {
    await quotaGuard.refundIfEarly(req, err)
    next(err)
  }
})

// GET /api/career/interview/history
router.get('/history', async (req, res, next) => {
  try {
    const { parsePagination } = require('../utils/pagination')
    const { limit, skip } = parsePagination(req.query)
    const sessions = await InterviewSession.find({ userId: req.user._id }).sort({ createdAt: -1 }).skip(skip).limit(limit)
    
    const formatted = sessions.map(s => interviewService.formatSession(s))

    res.json({ success: true, data: formatted })
  } catch (err) { next(err) }
})

module.exports = router
