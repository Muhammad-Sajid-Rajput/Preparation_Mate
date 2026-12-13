const express = require('express')
const Note = require('../models/Note')
const noteService = require('../services/noteService')
const { withSignedFileUrl } = require('../services/storage/cloudinaryService')
const { verifyToken } = require('../middleware/auth')
const quotaGuard = require('../middleware/quotaGuard')
const { validateUpload, rejectOversizeUpload } = require('../middleware/uploadValidation')
const { uploadLimiter } = require('../middleware/rateLimiter')
const { parsePagination } = require('../utils/pagination')
const router = express.Router()

router.use(verifyToken)

// GET /api/notes
router.get('/', async (req, res, next) => {
  try {
    const { limit, skip } = parsePagination(req.query)
    const notes = await Note.find({ userId: req.user._id }).select('-extractedText').sort({ createdAt: -1 }).skip(skip).limit(limit)
    res.json({ success: true, data: notes.map(withSignedFileUrl) })
  } catch (err) { next(err) }
})

// GET /api/notes/:id
router.get('/:id', async (req, res, next) => {
  try {
    const note = await Note.findOne({ _id: req.params.id, userId: req.user._id })
    if (!note) return res.status(404).json({ success: false, error: 'Note not found' })
    res.json({ success: true, data: withSignedFileUrl(note) })
  } catch (err) { next(err) }
})

// POST /api/notes/upload
const validateNoteUpload = async (req, res, next) => {
  const reject = async (error) => {
    await quotaGuard.refund(req)
    return res.status(400).json({ success: false, error })
  }
  if (!req.file) return reject('No file uploaded')
  const { title, subject } = req.body || {}
  if ((title !== undefined && (typeof title !== 'string' || title.length > 200))
      || (subject !== undefined && (typeof subject !== 'string' || subject.length > 200)))
    return reject('Title and subject must be text of at most 200 characters')
  next()
}

// Rate limit, declared-size check, and quota all run before multer
// buffers the file, so an over-quota or oversize upload costs no
// memory. Anything rejected after the reservation refunds it exactly
// once (validateUpload, validateNoteUpload, refundIfEarly below).
router.post('/upload', uploadLimiter, rejectOversizeUpload('pdf'), quotaGuard('pdf'), validateUpload('pdf'), validateNoteUpload, async (req, res, next) => {
  try {
    
    // Quota was reserved by quotaGuard; only the streak is updated here.
    // Reload so saving does not overwrite the reserved counters.
    const User = require('../models/User')
    await User.recordActivityFor(req.user._id).catch(() => {})

    const title = req.body?.title || req.file.originalname.replace(/\.[^/.]+$/, "")
    const subject = req.body?.subject || ""
    const note = await noteService.createNote(req.user._id, title, req.file.buffer, req.file.originalname, subject)

    res.status(201).json({ success: true, data: withSignedFileUrl(note) })
  } catch (err) {
    await quotaGuard.refundIfEarly(req, err)
    if (err.code === 'DUPLICATE_NOTE') {
      return res.status(409).json({
        success: false,
        error: err.message,
        code: 'DUPLICATE_NOTE',
        existing: err.existing,
      })
    }
    next(err)
  }
})

// POST /api/notes/:id/reprocess - retry AI processing for a failed note.
// Validity is checked before quota is reserved.
const validateReprocess = async (req, res, next) => {
  try {
    const note = await Note.findOne({ _id: req.params.id, userId: req.user._id }).select('processingStatus extractedText')
    if (!note) return res.status(404).json({ success: false, error: 'Note not found' })
    if (note.processingStatus !== 'failed')
      return res.status(409).json({ success: false, error: 'Only a failed note can be reprocessed.' })
    if (!note.extractedText)
      return res.status(409).json({ success: false, error: 'This note has no extracted text to reprocess. Please upload it again.' })
    next()
  } catch (err) { next(err) }
}
router.post('/:id/reprocess', uploadLimiter, validateReprocess, quotaGuard('pdf'), async (req, res, next) => {
  try {
    const note = await noteService.reprocessNote(req.params.id, req.user._id)
    if (!note) {
      await quotaGuard.refund(req)
      return res.status(409).json({ success: false, error: 'This note is no longer in a failed state.' })
    }
    res.json({ success: true, data: withSignedFileUrl(note) })
  } catch (err) {
    await quotaGuard.refundIfEarly(req, err)
    next(err)
  }
})

// DELETE /api/notes/:id
router.delete('/:id', async (req, res, next) => {
  try {
    const note = await noteService.deleteNote(req.params.id, req.user._id)
    if (!note) return res.status(404).json({ success: false, error: 'Note not found' })

    res.json({ success: true, data: { message: 'Note deleted successfully' } })
  } catch (err) { next(err) }
})

module.exports = router
