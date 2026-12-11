const express = require('express')
const Note = require('../models/Note')
const noteService = require('../services/noteService')
const { withSignedFileUrl } = require('../services/storage/cloudinaryService')
const { verifyToken } = require('../middleware/auth')
const quotaGuard = require('../middleware/quotaGuard')
const { validateUpload } = require('../middleware/uploadValidation')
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
const validateNoteUpload = (req, res, next) => {
  if (!req.file) return res.status(400).json({ success: false, error: 'No file uploaded' })
  const { title, subject } = req.body || {}
  if ((title !== undefined && (typeof title !== 'string' || title.length > 200))
      || (subject !== undefined && (typeof subject !== 'string' || subject.length > 200)))
    return res.status(400).json({ success: false, error: 'Title and subject must be text of at most 200 characters' })
  next()
}

router.post('/upload', validateUpload('pdf'), validateNoteUpload, quotaGuard('pdf'), async (req, res, next) => {
  try {
    
    // Quota was reserved by quotaGuard; only the streak is updated here.
    // Reload so saving does not overwrite the reserved counters.
    const User = require('../models/User')
    await User.recordActivityFor(req.user._id).catch(() => {})

    const title = req.body.title || req.file.originalname.replace(/\.[^/.]+$/, "")
    const subject = req.body.subject || ""
    const note = await noteService.createNote(req.user._id, title, req.file.buffer, req.file.originalname, subject)

    res.status(201).json({ success: true, data: withSignedFileUrl(note) })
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
