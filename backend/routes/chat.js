const express = require('express')
const mongoose = require('mongoose')
const chatService = require('../services/chatService')
const { verifyToken } = require('../middleware/auth')
const quotaGuard = require('../middleware/quotaGuard')
const { chatLimiter } = require('../middleware/rateLimiter')
const { publicErrorMessage } = require('../utils/publicError')
const router = express.Router()

router.use(verifyToken)

// GET /api/chat/sessions
router.get('/sessions', async (req, res, next) => {
  try {
    const { noteId } = req.query
    const sessions = await chatService.getSessions(req.user._id, noteId)
    res.json({ success: true, data: sessions })
  } catch (err) { next(err) }
})

// GET /api/chat/sessions/:id (full history for one session; the list
// endpoint returns metadata and previews only)
router.get('/sessions/:id', async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ success: false, error: 'Session not found' })
    }
    const session = await chatService.getSession(req.user._id, req.params.id)
    if (!session) return res.status(404).json({ success: false, error: 'Session not found' })
    res.json({ success: true, data: session })
  } catch (err) { next(err) }
})

// POST /api/chat/sessions
router.post('/sessions', async (req, res, next) => {
  try {
    const { noteId } = req.body || {}
    const session = await chatService.createSession(req.user._id, noteId)
    res.status(201).json({ success: true, data: session })
  } catch (err) { next(err) }
})

// DELETE /api/chat/sessions/:id
router.delete('/sessions/:id', async (req, res, next) => {
  try {
    const deleted = await chatService.deleteSession(req.user._id, req.params.id)
    if (!deleted.deletedCount) return res.status(404).json({ success: false, error: 'Session not found' })
    res.json({ success: true, message: 'Session deleted' })
  } catch (err) { next(err) }
})

// POST /api/chat/message
const validateMessage = (req, res, next) => {
  const { sessionId, text, noteId } = req.body || {}
  if (typeof sessionId !== 'string' || !mongoose.Types.ObjectId.isValid(sessionId)
      || typeof text !== 'string' || !text.trim() || text.length > 4000
      || (noteId !== undefined && noteId !== null && (typeof noteId !== 'string' || !mongoose.Types.ObjectId.isValid(noteId))))
    return res.status(400).json({ success: false, error: 'SessionId and text are required' })
  next()
}

router.post('/message', chatLimiter, validateMessage, quotaGuard('chat'), async (req, res, next) => {
  try {
    const { sessionId, text, noteId } = req.body || {}

    await chatService.streamMessage(
      res,
      sessionId,
      text,
      req.user._id,
      noteId
    )
  } catch (err) {
    // Early failures (unknown session/note) throw before streaming and
    // before any AI call; refund the reserved chat unit for those.
    if (!res.headersSent) await quotaGuard.refundIfEarly(req, err)
    if (res.headersSent) {
      res.write(`data: ${JSON.stringify({ type: 'error', content: publicErrorMessage(err) })}\n\n`)
      res.end()
    } else {
      next(err)
    }
  }
})

module.exports = router
