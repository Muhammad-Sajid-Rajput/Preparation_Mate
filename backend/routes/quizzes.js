const express = require('express')
const mongoose = require('mongoose')
const Quiz = require('../models/Quiz')
const QuizResult = require('../models/QuizResult')
const quizService = require('../services/quizService')
const { verifyToken } = require('../middleware/auth')
const quotaGuard = require('../middleware/quotaGuard')
const { aiRoutes, quizSubmitLimiter } = require('../middleware/rateLimiter')
const { parsePagination } = require('../utils/pagination')
const Note = require('../models/Note')
const { isNoteDeleted } = require('../utils/noteState')
const router = express.Router()

router.use(verifyToken)

// GET /api/quizzes/history
router.get('/history', async (req, res, next) => {
  try {
    const results = await QuizResult.find({ userId: req.user._id })
      .populate({
        path: 'quizId',
        select: 'title quizType questions difficulty noteTitle noteId'
      })
      .sort({ completedAt: -1 })
      .skip(parsePagination(req.query).skip)
      .limit(parsePagination(req.query).limit)

    const existingNoteIds = new Set(
      (await Note.find({ userId: req.user._id }).select('_id').lean())
        .map(n => n._id.toString())
    )
    // Clean outputs to match frontend format
    const formatted = results.map(r => {
      if (!r.quizId) return null;

      const formattedQuiz = quizService.formatQuiz(r.quizId);
      const formattedResult = quizService.formatQuizResult(r, r.quizId);

      return {
        id: r._id,
        quizId: r.quizId._id,
        title: quizService.cleanTitle(r.quizId.title),
        quizType: r.quizId.quizType,
        difficulty: r.quizId.difficulty || 'medium',
        noteTitle: r.quizId.noteTitle || '',
        noteId: r.quizId.noteId ? r.quizId.noteId.toString() : null,
        noteDeleted: isNoteDeleted(r.quizId.noteId, existingNoteIds),
        noteExists: Boolean(r.quizId.noteId) && existingNoteIds.has(r.quizId.noteId.toString()),
        score: r.score,
        completedAt: r.completedAt,
        questions: formattedQuiz.questions,
        answers: r.answers,
        topicScores: r.topicScores,
        results: formattedResult
      }
    }).filter(Boolean)

    res.json({ success: true, data: formatted })
  } catch (err) { next(err) }
})

// POST /api/quizzes/generate
// Runs before quotaGuard: a non-string quizType/difficulty (or other
// malformed input) is a 400 here, never a 500 after quota reservation.
const validateGenerate = (req, res, next) => {
  if (typeof req.body?.noteId !== 'string' || !mongoose.Types.ObjectId.isValid(req.body.noteId))
    return res.status(400).json({ success: false, error: 'A note must be selected to generate a quiz.' })
  try {
    const clean = quizService.validateGenerateInput({
      count: req.body.count,
      difficulty: req.body.difficulty,
      topics: req.body.topics,
      type: req.body.quizType,
    })
    req.body = {
      ...(req.body || {}),
      count: clean.count,
      difficulty: clean.difficulty,
      topics: clean.topics,
      quizType: clean.type,
    }
    next()
  } catch (err) {
    return res.status(err.statusCode || 400).json({ success: false, error: err.message })
  }
}

router.post('/generate', aiRoutes, validateGenerate, quotaGuard('quiz'), async (req, res, next) => {
  try {
    const { noteId, count, difficulty, topics, quizType } = req.body || {}

    const quiz = await quizService.generateQuiz({
      userId:     req.user._id,
      noteId,
      count:      parseInt(count) || 10,
      difficulty: difficulty || 'medium',
      topics:     topics || [],
      type:       quizType || 'multiple_choice',
    })
    const formattedQuiz = quizService.formatQuizForTaking(quiz)
    res.status(201).json({ success: true, data: formattedQuiz })
  } catch (err) {
    await quotaGuard.refundIfEarly(req, err)
    next(err)
  }
})

// POST /api/quizzes/submit/:id
router.post('/submit/:id', quizSubmitLimiter, async (req, res, next) => {
  try {
    const { answers } = req.body || {}
    if (!answers) {
      return res.status(400).json({ success: false, error: 'Answers are required' })
    }

    const quiz = await Quiz.findOne({ _id: req.params.id, userId: req.user._id })
    if (!quiz) {
      return res.status(404).json({ success: false, error: 'Quiz not found' })
    }

    // Map answers map/object or array to the backend expected array format
    let answersArray = []
    if (Array.isArray(answers)) {
      answersArray = answers.map(val => parseInt(val) ?? -1)
    } else {
      // It's a dictionary of questionId -> optionId
      answersArray = quiz.questions.map(q => {
        const qId = q._id.toString()
        const selectedOptId = answers[qId]
        if (selectedOptId === undefined || selectedOptId === null) return -1
        const val = parseInt(selectedOptId)
        return isNaN(val) ? -1 : val
      })
    }

    const result = await quizService.submitQuiz(req.user._id, req.params.id, answersArray)
    const formattedResult = quizService.formatQuizResult(result, quiz)
    formattedResult.noteId = quiz.noteId ? quiz.noteId.toString() : null
    formattedResult.noteExists = quiz.noteId
      ? Boolean(await Note.exists({ _id: quiz.noteId, userId: req.user._id }))
      : false
    formattedResult.noteDeleted = !formattedResult.noteExists
    res.json({ success: true, data: formattedResult })
  } catch (err) { next(err) }
})

module.exports = router
