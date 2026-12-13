const { logger } = require('../utils/logger')
const express = require('express')
const resumeService = require('../services/resumeService')
const ResumeReview = require('../models/ResumeReview')
const fileUploader = require('../services/storage/cloudinaryService')
const { verifyToken } = require('../middleware/auth')
const quotaGuard = require('../middleware/quotaGuard')
const { validateUpload, rejectOversizeUpload } = require('../middleware/uploadValidation')
const { uploadLimiter } = require('../middleware/rateLimiter')
const router = express.Router()

router.use(verifyToken)

// POST /api/career/resume/analyze
const validateAnalyze = async (req, res, next) => {
  const reject = async (error) => {
    await quotaGuard.refund(req)
    return res.status(400).json({ success: false, error })
  }
  if (!req.file) return reject('No file uploaded')
  if (typeof req.body?.role !== 'string' || !req.body.role.trim() || req.body.role.length > 200)
    return reject('Target role is required')
  next()
}

// Same ordering as note upload: limiter, size precheck, and quota
// before multer buffers anything; post-reservation rejections refund.
router.post('/analyze', uploadLimiter, rejectOversizeUpload('resume'), quotaGuard('resume'), validateUpload('resume'), validateAnalyze, async (req, res, next) => {
  try {
    const { role, jobDescription } = req.body || {}

    const result = await resumeService.analyzeResume(
      req.user._id,
      req.file.buffer,
      req.file.originalname,
      role,
      jobDescription
    )

    res.status(201).json({ success: true, data: result })
  } catch (err) {
    await quotaGuard.refundIfEarly(req, err)
    next(err)
  }
})

// GET /api/career/resume/history - own past reviews, summary fields only
router.get('/history', async (req, res, next) => {
  try {
    const reviews = await ResumeReview.find({ userId: req.user._id })
      .sort({ createdAt: -1 }).limit(50)
      .select('targetRole atsScore keywordMatch format length parsedPreview createdAt')
      .lean()
    res.json({ success: true, data: reviews.map((r) => ({ ...r, id: r._id.toString() })) })
  } catch (err) { next(err) }
})

// GET /api/career/resume/history/:id - one own past review in full,
// so past reviews in the UI open the same report as a fresh analysis.
router.get('/history/:id', async (req, res, next) => {
  try {
    const review = await ResumeReview.findOne({ _id: req.params.id, userId: req.user._id }).lean()
    if (!review) return res.status(404).json({ success: false, error: 'Resume review not found' })
    const { publicId, resourceType, deliveryType, fileUrl, ...rest } = review
    res.json({
      success: true,
      data: { ...rest, id: review._id.toString(), role: review.targetRole },
    })
  } catch (err) { next(err) }
})

// DELETE /api/career/resume/:id
router.delete('/:id', async (req, res, next) => {
  try {
    const review = await ResumeReview.findOne({ _id: req.params.id, userId: req.user._id })
    if (!review) return res.status(404).json({ success: false, error: 'Resume review not found' })
    // DB row first, stored file second (same order as note delete):
    // a refresh during slow storage cleanup must not resurrect the
    // review, and a storage failure leaves an orphan file, never a
    // live review pointing at a deleted file.
    await ResumeReview.deleteOne({ _id: review._id, userId: req.user._id })
    if (review.publicId) {
      await fileUploader.deleteFile(review.publicId, review.resourceType, review.deliveryType).catch((err) =>
        logger.error('resume_log', { message: '[resume] stored file deletion failed:', error: err.message }))
    }
    res.json({ success: true, data: { message: 'Resume review deleted' } })
  } catch (err) { next(err) }
})

module.exports = router
