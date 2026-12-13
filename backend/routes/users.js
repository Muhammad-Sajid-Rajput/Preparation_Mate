const express  = require('express')
const { verifyToken } = require('../middleware/auth')
const { passwordChangeLimiter, accountDeleteLimiter } = require('../middleware/rateLimiter')
const {
  isValidPassword, PASSWORD_POLICY_ERROR, hashPassword, verifyPassword,
} = require('../utils/credentials')
const User     = require('../models/User')
const { deleteAccountCascade } = require('../services/accountService')
const { clearRefreshCookieOptions } = require('../config/cookies')
const { withActivity } = require('../utils/activity')
const Note = require('../models/Note')
const Quiz = require('../models/Quiz')
const QuizResult = require('../models/QuizResult')
const TopicMastery = require('../models/TopicMastery')
const StudyPlan = require('../models/StudyPlan')
const Task = require('../models/Task')
const ChatSession = require('../models/ChatSession')
const InterviewSession = require('../models/InterviewSession')
const ResumeReview = require('../models/ResumeReview')
const router   = express.Router()

router.use(verifyToken)

// GET /api/users/me
router.get('/me', (req, res) => {
  const u = req.user.toObject()
  delete u.passwordHash
  delete u.refreshTokenHash
  delete u.prevRefreshTokenHash
  delete u.prevRefreshTokenRotatedAt
  delete u.tokenVersion
  delete u.otpHash
  delete u.otpExpiresAt
  delete u.otpAttempts
  res.json({ success: true, data: withActivity(u) })
})

// GET /api/users/me/export
// Complete export of the account's own data: profile, notes (with
// extracted text and summary), quizzes and results, topic mastery,
// study plan and tasks, chat sessions, interview sessions, and resume
// reviews. Storage internals (publicId, delivery type, signed file
// URLs) and credential material are excluded; note chunk embeddings
// are derived data and are not included.
router.get('/me/export', async (req, res, next) => {
  try {
    const userId = req.user._id
    const stripStorage = (rows) => rows.map((row) => {
      const { publicId, resourceType, deliveryType, fileUrl, ...rest } = row
      return rest
    })
    const [notes, quizzes, quizResults, topicMastery, studyPlan, tasks,
      chatSessions, interviewSessions, resumeReviews] = await Promise.all([
      Note.find({ userId }).sort({ createdAt: -1 }).lean(),
      Quiz.find({ userId }).sort({ createdAt: -1 }).lean(),
      QuizResult.find({ userId }).sort({ createdAt: -1 }).lean(),
      TopicMastery.find({ userId }).sort({ topic: 1 }).lean(),
      StudyPlan.findOne({ userId }).lean(),
      Task.find({ userId }).sort({ dateAssigned: 1 }).lean(),
      ChatSession.find({ userId }).sort({ lastUpdated: -1 }).lean(),
      InterviewSession.find({ userId }).sort({ createdAt: -1 }).lean(),
      ResumeReview.find({ userId }).sort({ createdAt: -1 }).lean(),
    ])
    const profile = req.user.toObject()
    for (const key of ['passwordHash', 'refreshTokenHash', 'prevRefreshTokenHash',
      'prevRefreshTokenRotatedAt', 'tokenVersion', 'otpHash', 'otpExpiresAt', 'otpAttempts']) {
      delete profile[key]
    }
    res.json({
      success: true,
      data: {
        exportedAt: new Date().toISOString(),
        profile: withActivity(profile),
        notes: stripStorage(notes),
        quizzes,
        quizResults,
        topicMastery,
        studyPlan,
        tasks,
        chatSessions,
        interviewSessions,
        resumeReviews: stripStorage(resumeReviews),
      },
    })
  } catch (err) { next(err) }
})

// PATCH /api/users/me
router.patch('/me', async (req, res, next) => {
  try {
    const body = req.body || {}
    const update = {}
    if ('name' in body) {
      if (typeof body.name !== 'string' ||
          body.name.trim().length < 2 || body.name.trim().length > 100)
        return res.status(400).json({ success: false, error: 'Name must be between 2 and 100 characters' })
      update.name = body.name.trim()
    }
    if ('goalPreference' in body) {
      if (!['exam', 'interview', 'both', 'learning'].includes(body.goalPreference))
        return res.status(400).json({ success: false, error: 'Invalid goal preference' })
      update.goalPreference = body.goalPreference
    }
    if (Object.keys(update).length === 0)
      return res.status(400).json({ success: false, error: 'No valid fields to update' })
    const updated = await User.findByIdAndUpdate(
      req.user._id,
      { $set: update },
      { returnDocument: 'after', runValidators: true,
        select: '-passwordHash -refreshTokenHash -prevRefreshTokenHash -prevRefreshTokenRotatedAt -tokenVersion -otpHash -otpExpiresAt -otpAttempts' }
    )
    if (!updated)
      return res.status(404).json({ success: false, error: 'User not found' })
    res.json({ success: true, data: updated })
  } catch (err) { next(err) }
})

// PATCH /api/users/me/password
router.patch('/me/password', passwordChangeLimiter, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {}
    if (typeof currentPassword !== 'string' || !currentPassword)
      return res.status(400).json({ success: false, error: 'Current password is required' })
    if (!isValidPassword(newPassword))
      return res.status(400).json({ success: false, error: PASSWORD_POLICY_ERROR })
    if (newPassword === currentPassword)
      return res.status(400).json({ success: false, error: 'New password must be different from the current password' })
    const user = await User.findById(req.user._id)
    if (!user)
      return res.status(404).json({ success: false, error: 'User not found' })
    const valid = await verifyPassword(currentPassword, user.passwordHash)
    if (!valid)
      return res.status(400).json({ success: false, error: 'Current password is incorrect' })
    user.passwordHash    = await hashPassword(newPassword)
    user.refreshTokenHash = undefined
    user.prevRefreshTokenHash = undefined
    user.prevRefreshTokenRotatedAt = undefined
    user.tokenVersion = (user.tokenVersion ?? 0) + 1
    await user.save()
    res.clearCookie('refreshToken', clearRefreshCookieOptions())
    res.json({ success: true, data: { message: 'Password updated. Please log in again.' } })
  } catch (err) { next(err) }
})

// DELETE /api/users/me
// Password-guessing limiter: a stolen access token must not get
// unlimited tries at the deletion password.
router.delete('/me', accountDeleteLimiter, async (req, res, next) => {
  try {
    const { password } = req.body || {}
    if (typeof password !== 'string' || !password)
      return res.status(400).json({ success: false, error: 'Password confirmation is required to delete your account' })
    const user = await User.findById(req.user._id)
    const valid = user && await verifyPassword(password, user.passwordHash)
    if (!valid)
      return res.status(400).json({ success: false, error: 'Password is incorrect' })
    await deleteAccountCascade(req.user._id)
    res.clearCookie('refreshToken', clearRefreshCookieOptions())
    res.json({ success: true, data: { message: 'Account deleted.' } })
  } catch (err) { next(err) }
})

module.exports = router
