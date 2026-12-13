// Builds per-topic performance history from quiz results.
//
// Uses the topicScores stored on each QuizResult at submission time
// ({ topic, correct, total }). The previous implementation recomputed
// correctness from populated quiz questions, but the populate projection
// ('questions.topic') stripped correctIndex, so every answer compared
// unequal and history was always 0%.
//
// Results without stored topicScores (legacy rows) fall back to the
// populated questions, which must then include correctIndex.
const buildTopicHistory = (quizResults) => {
  // Topic names are AI/PDF-controlled, so every topic-keyed object is
  // null-prototype: a topic named __proto__ or constructor must be an
  // ordinary key, never a write to (or read from) Object.prototype.
  // topicName -> { dateString -> { correct, total } }
  const topicPerformanceMap = Object.create(null)
  // topicName -> Set of quizId
  const topicQuizzesMap = Object.create(null)
  // topicName -> noteId
  const topicNoteMap = Object.create(null)
  // topicName -> [noteId, ...] every note a quiz on this topic came from
  const topicNoteIdsMap = Object.create(null)

  const record = (topic, dateStr, correct, total, quizId, noteIdStr) => {
    if (!topic || !(total > 0)) return
    if (noteIdStr && !topicNoteMap[topic]) topicNoteMap[topic] = noteIdStr
    if (noteIdStr) {
      if (!topicNoteIdsMap[topic]) topicNoteIdsMap[topic] = []
      if (!topicNoteIdsMap[topic].includes(noteIdStr)) topicNoteIdsMap[topic].push(noteIdStr)
    }
    if (!topicQuizzesMap[topic]) topicQuizzesMap[topic] = new Set()
    if (quizId) topicQuizzesMap[topic].add(quizId)
    if (!topicPerformanceMap[topic]) topicPerformanceMap[topic] = Object.create(null)
    if (!topicPerformanceMap[topic][dateStr]) {
      topicPerformanceMap[topic][dateStr] = { correct: 0, total: 0 }
    }
    topicPerformanceMap[topic][dateStr].correct += correct
    topicPerformanceMap[topic][dateStr].total += total
  }

  ;(quizResults || []).forEach((r) => {
    if (!r || !r.completedAt) return
    const quiz = r.quizId && typeof r.quizId === 'object' ? r.quizId : null
    const quizId = quiz?._id ? quiz._id.toString() : null
    const noteIdStr = quiz?.noteId ? quiz.noteId.toString() : null
    const dateStr = new Date(r.completedAt).toISOString().split('T')[0]

    const stored = Array.isArray(r.topicScores)
      ? r.topicScores.filter((ts) => ts && ts.topic && Number(ts.total) > 0)
      : []

    if (stored.length > 0) {
      stored.forEach((ts) => {
        const total = Number(ts.total)
        const correct = Math.min(total, Math.max(0, Number(ts.correct) || 0))
        record(ts.topic, dateStr, correct, total, quizId, noteIdStr)
      })
      return
    }

    // Legacy fallback: recompute from answers. Requires the populate
    // projection to include questions.correctIndex.
    if (!quiz || !Array.isArray(quiz.questions)) return
    quiz.questions.forEach((q, idx) => {
      // Matches the topic name quizService stores in topicScores/mastery.
      const topic = q.topic || 'General Core'
      const isCorrect = Array.isArray(r.answers) && r.answers[idx] === q.correctIndex
      record(topic, dateStr, isCorrect ? 1 : 0, 1, quizId, noteIdStr)
    })
  })

  return { topicPerformanceMap, topicQuizzesMap, topicNoteMap, topicNoteIdsMap }
}

// topicPerformanceMap entry -> sorted [{ date, score }] percentage points.
const historyPoints = (performanceByDate) =>
  Object.entries(performanceByDate || {})
    .map(([date, stats]) => ({
      date,
      score: stats.total > 0 ? Math.round((stats.correct / stats.total) * 100) : 0,
    }))
    .sort((a, b) => a.date.localeCompare(b.date))

// A topic is live only while at least one note it was measured from
// still exists. Deleting every note behind a topic makes its mastery
// history, not current state: it must leave gaps, review queue, and
// readiness instead of offering Practice on a deleted note.
const liveNoteIdForTopic = (topic, topicNoteIdsMap, existingNoteIds) => {
  const ids = (topicNoteIdsMap && Object.prototype.hasOwnProperty.call(topicNoteIdsMap, topic)
    ? topicNoteIdsMap[topic] : null) || []
  return ids.find((id) => existingNoteIds.has(String(id))) || null
}

const filterLiveMasteries = (masteries, topicNoteIdsMap, existingNoteIds) =>
  (masteries || []).filter((m) => liveNoteIdForTopic(m.topic, topicNoteIdsMap, existingNoteIds))

module.exports = { buildTopicHistory, historyPoints, liveNoteIdForTopic, filterLiveMasteries }
