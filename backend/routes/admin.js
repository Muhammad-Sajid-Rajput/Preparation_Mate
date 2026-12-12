const express  = require('express')
const { verifyToken, requireRole } = require('../middleware/auth')
const adminService = require('../services/adminService')
const User     = require('../models/User')
const router   = express.Router()

router.use(verifyToken, requireRole('admin'))

// GET /api/admin/metrics
router.get('/metrics', async (req, res, next) => {
  try {
    const data = await adminService.getMetrics()
    res.json({ success: true, data })
  } catch (err) { next(err) }
})

// GET /api/admin/api-usage?days=7
router.get('/api-usage', async (req, res, next) => {
  try {
    const days = parseInt(req.query.days) || 7
    const data = await adminService.getApiUsage(days)
    res.json({ success: true, data })
  } catch (err) { next(err) }
})

// GET /api/admin/errors?page=1&limit=20
router.get('/errors', async (req, res, next) => {
  try {
    const page  = parseInt(req.query.page)  || 1
    const limit = parseInt(req.query.limit) || 20
    const data  = await adminService.getErrorLogs(page, limit)
    res.json({ success: true, data })
  } catch (err) { next(err) }
})

// GET /api/admin/users?page=1&search=
router.get('/users', async (req, res, next) => {
  try {
    const { parsePagination } = require('../utils/pagination')
    const { page, limit } = parsePagination(req.query, 20, 100)
    const search = (req.query.search || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const query  = search
      ? { $or: [
          { name:  { $regex: search, $options: 'i' } },
          { email: { $regex: search, $options: 'i' } },
        ]}
      : {}
    const [users, total] = await Promise.all([
      User.find(query)
        .select('-passwordHash -refreshTokenHash -prevRefreshTokenHash -tokenVersion -otpHash -otpAttempts')
        .skip((page - 1) * limit)
        .limit(limit)
        .sort({ createdAt: -1 }),
      User.countDocuments(query),
    ])
    res.json({ success: true, data: { users, total, page } })
  } catch (err) { next(err) }
})

// PATCH /api/admin/users/:id
router.patch('/users/:id', async (req, res, next) => {
  try {
    const body = req.body || {}
    const update = {}
    if ('role' in body) {
      if (!['user', 'admin'].includes(body.role))
        return res.status(400).json({ success: false, error: 'Invalid role' })
      update.role = body.role
    }
    if ('resetQuota' in body) {
      if (typeof body.resetQuota !== 'boolean')
        return res.status(400).json({ success: false, error: 'resetQuota must be a boolean' })
      if (body.resetQuota) {
        update.usageStats = {
          date:        new Date(),
          chatCount:   0,
          quizCount:   0,
          resumeCount: 0,
          pdfCount:    0,
          interviewCount: 0,
          plannerCount:   0,
        }
      }
    }
    if (Object.keys(update).length === 0)
      return res.status(400).json({ success: false, error: 'No valid fields to update' })
    const user = await User.findByIdAndUpdate(
      req.params.id,
      { $set: update },
      { returnDocument: 'after', runValidators: true,
        select: '-passwordHash -refreshTokenHash -prevRefreshTokenHash -tokenVersion -otpHash -otpAttempts' }
    )
    if (!user)
      return res.status(404).json({ success: false, error: 'User not found' })
    res.json({ success: true, data: user })
  } catch (err) { next(err) }
})

module.exports = router
