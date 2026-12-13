const express = require('express')
const TopicMastery = require('../models/TopicMastery')
const QuizResult = require('../models/QuizResult')
const Note = require('../models/Note')
const { verifyToken } = require('../middleware/auth')
const { buildTopicHistory, historyPoints, liveNoteIdForTopic, filterLiveMasteries } = require('../utils/gapsHistory')
const { buildReviewQueue } = require('../utils/reviewQueue')
const router = express.Router()

router.use(verifyToken)

// GET /api/gaps/report
router.get('/report', async (req, res, next) => {
  try {
    const userId = req.user._id

    // 1. Fetch all topic masteries for this user
    const masteries = await TopicMastery.find({ userId })

    // 2. Fetch all notes to build a quick noteId -> noteTitle map
    const notes = await Note.find({ userId }).select('title').lean()
    const noteMap = {}
    notes.forEach(n => {
      noteMap[n._id.toString()] = n.title
    })

    // 3. Fetch user's quiz history to extract trend, quizCount, and history data points
    const quizResults = await QuizResult.find({ userId })
      .populate({ path: 'quizId', select: 'title noteId questions.topic questions.correctIndex' })
      .sort({ completedAt: 1 }) // oldest first to build linear timeline

    // Build timeline data points per topic from stored topicScores
    // (see utils/gapsHistory: recomputing from a topic-only projection
    // stripped correctIndex and made every history point 0%).
    const { topicPerformanceMap, topicQuizzesMap, topicNoteIdsMap } =
      buildTopicHistory(quizResults)

    // Only topics measured from a note that still exists are current
    // gaps. Deleted-note topics are history, not practice targets.
    const existingNoteIds = new Set(notes.map(n => n._id.toString()))
    const liveMasteries = filterLiveMasteries(masteries, topicNoteIdsMap, existingNoteIds)

    // Compile topics list
    const topics = liveMasteries.map(m => {
      const name = m.topic
      const mastery = m.masteryScore || 0

      // Get history points
      const history = historyPoints(topicPerformanceMap[name])

      // Determine trend
      let trend = 'stable'
      if (history.length >= 2) {
        const lastScore = history[history.length - 1].score
        const prevScore = history[history.length - 2].score
        if (lastScore > prevScore) trend = 'up'
        else if (lastScore < prevScore) trend = 'down'
      }

      // Quiz Count
      const quizCount = topicQuizzesMap[name] ? topicQuizzesMap[name].size : 0

      // Note associations
      const noteId = liveNoteIdForTopic(name, topicNoteIdsMap, existingNoteIds)
      const noteTitle = noteMap[noteId] || 'Custom Note'

      // Generate AI Insights text
      let insights = 'Practice more quizzes to help AI outline your custom learning report.'
      if (mastery < 40) {
        insights = `This topic is currently a critical gap. Focus on studying key concepts in "${noteTitle}" and take a targeted quiz to build confidence.`
      } else if (mastery < 60) {
        insights = `You are making progress but need more practice. Review details in "${noteTitle}" and test yourself on this topic specifically.`
      } else if (mastery < 80) {
        insights = `Good understanding! Try practicing a few more quizzes to lock in your knowledge on "${noteTitle}" and turn this into a mastered topic.`
      } else {
        insights = `Excellent mastery! You have a solid grasp of "${noteTitle}" concepts. Keep it fresh by doing periodic reviews.`
      }

      // If history is empty, populate with a default baseline point
      if (history.length === 0) {
        history.push({
          date: m.lastUpdated.toISOString().split('T')[0],
          score: mastery
        })
      }

      return {
        name,
        mastery,
        attempts: m.attempts || 0,
        correct: m.correct || 0,
        trend,
        quizCount,
        noteId,
        noteTitle,
        history,
        insights
      }
    })

    // Calculate Summary Stats
    const weakTopics = topics.filter(t => t.mastery < 60).length
    const avgMastery = topics.length > 0
      ? topics.reduce((acc, t) => acc + t.mastery, 0) / topics.length
      : 0
    const improving = topics.filter(t => t.trend === 'up').length

    const summary = {
      topicCount: topics.length,
      weakTopics,
      avgMastery,
      improving
    }

    res.json({
      success: true,
      data: {
        topics,
        summary,
        noteCount: notes.length
      }
    })
  } catch (err) { next(err) }
})

// GET /api/gaps/review-queue
// Topics due for review today under the app scheduling rule in
// utils/reviewQueue, each with the real numbers behind it.
router.get('/review-queue', async (req, res, next) => {
  try {
    const userId = req.user._id
    const masteries = await TopicMastery.find({ userId })
    const [quizResults, notes] = await Promise.all([
      QuizResult.find({ userId })
        .populate({ path: 'quizId', select: 'noteId questions.topic questions.correctIndex' })
        .sort({ completedAt: 1 }),
      Note.find({ userId }).select('_id').lean(),
    ])
    const { topicPerformanceMap, topicNoteIdsMap } = buildTopicHistory(quizResults)
    const existingNoteIds = new Set(notes.map(n => n._id.toString()))
    const liveMasteries = filterLiveMasteries(masteries, topicNoteIdsMap, existingNoteIds)

    const topics = liveMasteries.map((m) => {
      const history = historyPoints(topicPerformanceMap[m.topic])
      const lastPoint = history[history.length - 1] || null
      return {
        name: m.topic,
        mastery: m.masteryScore || 0,
        attempts: m.attempts || 0,
        correct: m.correct || 0,
        noteId: liveNoteIdForTopic(m.topic, topicNoteIdsMap, existingNoteIds),
        lastAttemptAt: lastPoint ? `${lastPoint.date}T00:00:00Z` : m.lastUpdated,
        lastScore: lastPoint ? lastPoint.score : null,
      }
    })

    res.json({
      success: true,
      data: {
        queue: buildReviewQueue(topics),
        noteCount: notes.length,
        rule: 'Weaker topics come back sooner: mastery below 40 every day, 40 to 59 every 2 days, 60 to 79 every 4 days, 80 and above every 7 days.',
      },
    })
  } catch (err) { next(err) }
})

module.exports = router
