const express = require('express')
const resumeService = require('../services/resumeService')
const ResumeReview = require('../models/ResumeReview')
const fileUploader = require('../services/storage/cloudinaryService')
const { verifyToken } = require('../middleware/auth')
const quotaGuard = require('../middleware/quotaGuard')
const { validateUpload } = require('../middleware/uploadValidation')
const router = express.Router()

router.use(verifyToken)

// POST /api/career/resume/analyze
const validateAnalyze = (req, res, next) => {
  if (!req.file) return res.status(400).json({ success: false, error: 'No file uploaded' })
  if (typeof req.body?.role !== 'string' || !req.body.role.trim())
    return res.status(400).json({ success: false, error: 'Target role is required' })
  next()
}

router.post('/analyze', validateUpload('resume'), validateAnalyze, quotaGuard('resume'), async (req, res, next) => {
  try {
    const { role, jobDescription } = req.body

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

// DELETE /api/career/resume/:id
router.delete('/:id', async (req, res, next) => {
  try {
    const review = await ResumeReview.findOne({ _id: req.params.id, userId: req.user._id })
    if (!review) return res.status(404).json({ success: false, error: 'Resume review not found' })
    if (review.publicId) {
      await fileUploader.deleteFile(review.publicId, review.resourceType, review.deliveryType).catch((err) =>
        console.error('[resume] stored file deletion failed:', err.message))
    }
    await ResumeReview.deleteOne({ _id: review._id, userId: req.user._id })
    res.json({ success: true, data: { message: 'Resume review deleted' } })
  } catch (err) { next(err) }
})

module.exports = router
