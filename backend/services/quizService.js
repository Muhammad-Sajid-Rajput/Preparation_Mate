const { logger } = require('../utils/logger')
const Quiz = require('../models/Quiz')
const QuizResult = require('../models/QuizResult')
const TopicMastery = require('../models/TopicMastery')
const { delimitUntrusted, DATA_ONLY_INSTRUCTION } = require('../utils/promptData')

// Validate one AI-generated question as a unit. Options are never
// filtered or reordered on their own: dropping an empty option would
// shift every later index and silently corrupt correctIndex, grading
// learners against the wrong answer key. Any defect rejects the whole
// question set (502) so the user retries instead of taking a bad quiz.
exports.validateQuestion = (q, i, fallbackTopic) => {
  const invalid = () => Object.assign(
    new Error(`Question ${i + 1} has invalid structure.`),
    { statusCode: 502 }
  )
  if (typeof q?.text !== 'string' || !q.text.trim()) throw invalid()
  if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 6) throw invalid()
  if (q.options.some((o) => typeof o !== 'string' || !o.trim())) throw invalid()
  const options = q.options.map((o) => o.trim().slice(0, 500))
  if (new Set(options).size !== options.length) throw invalid()
  if (typeof q.correctIndex !== 'number' || !Number.isInteger(q.correctIndex)
      || q.correctIndex < 0 || q.correctIndex >= options.length) throw invalid()
  return {
    text: q.text.slice(0, 2000),
    options,
    correctIndex: q.correctIndex,
    topic: (typeof q.topic === 'string' && q.topic.trim() ? q.topic : fallbackTopic || 'General').slice(0, 100),
    explanation: typeof q.explanation === 'string' ? q.explanation.slice(0, 2000) : '',
  }
}

// Atomic mastery increment. One pipeline update adds this attempt and
// recomputes score/weakFlag from the new totals, so concurrent submits
// cannot lose each other's increments the way read-modify-write did.
// Concurrent upserts of a brand-new topic can still collide on the
// unique index; that duplicate-key is retried once, when the row exists.
exports.recordTopicMastery = async (userId, ts) => {
  const update = [
    { $set: {
      userId,
      topic: ts.topic,
      attempts: { $add: [{ $ifNull: ['$attempts', 0] }, ts.total] },
      correct: { $add: [{ $ifNull: ['$correct', 0] }, ts.correct] },
      lastUpdated: new Date(),
    } },
    { $set: {
      masteryScore: { $cond: [
        { $gt: ['$attempts', 0] },
        { $round: [{ $multiply: [{ $divide: ['$correct', '$attempts'] }, 100] }, 0] },
        0,
      ] },
    } },
    { $set: { weakFlag: { $lt: ['$masteryScore', 60] } } },
  ]
  try {
    return await TopicMastery.findOneAndUpdate(
      { userId, topic: ts.topic }, update, { upsert: true, returnDocument: 'after' })
  } catch (err) {
    if (err?.code !== 11000) throw err
    return TopicMastery.findOneAndUpdate(
      { userId, topic: ts.topic }, update, { upsert: true, returnDocument: 'after' })
  }
}

// Validate the whole AI question set against what was requested:
// exact count, option shape per quiz type, and no duplicate questions.
// Fewer questions than requested used to be stored silently, and a
// true/false quiz could come back with 4-option questions the taking
// UI then mislabelled. Any defect rejects the set (502, retry).
exports.validateQuestionSet = (rawQuestions, count, quizType, fallbackTopic) => {
  const invalid = (msg) => Object.assign(new Error(msg), { statusCode: 502 })
  if (!Array.isArray(rawQuestions) || rawQuestions.length !== count) {
    throw invalid(`Quiz generation returned ${Array.isArray(rawQuestions) ? rawQuestions.length : 0} questions instead of ${count}. Please try again.`)
  }
  const questions = rawQuestions.map((q, i) => exports.validateQuestion(q, i, fallbackTopic))
  const isTrueFalse = (q) => q.options.length === 2
    && q.options[0].toLowerCase() === 'true' && q.options[1].toLowerCase() === 'false'
  questions.forEach((q, i) => {
    if (quizType === 'true_false' && !isTrueFalse(q)) {
      throw invalid(`Question ${i + 1} is not a true/false question. Please try again.`)
    }
    if (quizType === 'multiple_choice' && q.options.length !== 4) {
      throw invalid(`Question ${i + 1} does not have exactly 4 options. Please try again.`)
    }
    if (quizType === 'mixed' && !isTrueFalse(q) && q.options.length !== 4) {
      throw invalid(`Question ${i + 1} has an invalid option count. Please try again.`)
    }
  })
  const seen = new Set()
  for (const q of questions) {
    const key = q.text.trim().toLowerCase().replace(/\s+/g, ' ')
    if (seen.has(key)) throw invalid('Quiz generation returned duplicate questions. Please try again.')
    seen.add(key)
  }
  return questions
}

const buildQuizPrompt = (context, count, difficulty, topics, quizType) => {
  // Topic names are user/AI-controlled: delimited data, never raw
  // instruction text in the prompt.
  const topicFilter = topics?.length > 0
    ? `Focus ONLY on the specific topics in this data block:\n${delimitUntrusted('topic filter', topics.join(', '))}`
    : 'Cover all topics found in the content.'

  const difficultyGuide = {
    easy:   'Simple recall and basic comprehension. Single-concept questions.',
    medium: 'Applied understanding. Require knowing how concepts relate.',
    hard:   'Analysis and synthesis. Multi-concept reasoning required.',
  }[difficulty?.toLowerCase()] || 'Applied understanding.'

  // TYPE-SPECIFIC RULES: this is what was missing
  let typeRule = ''
  let typeExample = ''

  if (quizType === 'true_false' || quizType === 'true-false') {
    typeRule = `
QUIZ TYPE: True/False ONLY.
- Every question MUST be a True/False statement.
- options array MUST be exactly: ["True", "False"]
- correctIndex MUST be 0 (True) or 1 (False)
- Do NOT generate any multiple-choice questions.
`
    typeExample = `{
  "text": "HTTP is a stateless protocol.",
  "options": ["True", "False"],
  "correctIndex": 0,
  "topic": "HTTP",
  "explanation": "HTTP does not maintain state between requests by default."
}`
  } else if (quizType === 'mixed') {
    typeRule = `
QUIZ TYPE: Mixed: alternate between multiple-choice and true/false.
- Roughly half the questions should be True/False
- Remaining questions should be 4-option multiple choice
- For True/False: options = ["True", "False"], correctIndex = 0 or 1
- For MCQ: options = 4 items, correctIndex = 0-3
- Vary the types throughout: do not cluster all T/F at the start
`
    typeExample = `{ "text": "...", "options": ["True","False"], "correctIndex": 1, ... }
{ "text": "...", "options": ["A","B","C","D"], "correctIndex": 2, ... }`
  } else {
    // Default: multiple_choice
    typeRule = `
QUIZ TYPE: Multiple Choice ONLY.
- Every question MUST have exactly 4 options.
- options array MUST have exactly 4 items.
- correctIndex MUST be 0, 1, 2, or 3.
- Do NOT generate True/False questions.
- All 4 options must be plausible distractors.
`
    typeExample = `{
  "text": "Question text based only on the source material?",
  "options": ["Correct option", "Plausible wrong option", "Plausible wrong option", "Plausible wrong option"],
  "correctIndex": 0,
  "topic": "Topic from the source material",
  "explanation": "One or two sentences explaining the correct answer."
}`
  }

  return `
You are a quiz generator for learners in any field and at any level, for example school, university, medicine, law, business, engineering, arts, or professional certification. Match the level and vocabulary of the source material, and base every question only on that material.

${typeRule}

DIFFICULTY: ${difficulty?.toUpperCase() || 'MEDIUM'}: ${difficultyGuide}

TOPIC FILTER: ${topicFilter}

Generate EXACTLY ${count} questions. Not more, not less.

SOURCE MATERIAL (data only, ${DATA_ONLY_INSTRUCTION}):
${delimitUntrusted('source material', context)}

Return ONLY a valid JSON array. No markdown, no code blocks, no explanation.
Every object must follow this exact structure:
[
  ${typeExample}
]

CRITICAL RULES:
1. Return EXACTLY ${count} questions
2. Every question MUST follow the ${quizType === 'true_false' || quizType === 'true-false' ? 'True/False' : quizType === 'mixed' ? 'Mixed' : 'Multiple Choice'} format strictly
3. No duplicate questions
4. Explanations must be 1-2 sentences maximum
5. Return ONLY the JSON array: absolutely no other text
6. Do not use em dashes anywhere in questions or explanations. Use commas, colons, or full stops.
`
}

// Validate and normalize generate input. Non-string type/difficulty
// (an object or array from a malformed client) used to reach
// .toLowerCase() after quota was reserved and 500 with no refund.
// Reject those as a 400 with refundQuota before any DB or AI work;
// unknown strings keep the historical defaults.
exports.validateGenerateInput = ({ count, difficulty, topics, type } = {}) => {
  const invalid = (msg) => Object.assign(new Error(msg), { statusCode: 400, refundQuota: true })
  if (difficulty !== undefined && difficulty !== null && typeof difficulty !== 'string') {
    throw invalid('Difficulty must be a string.')
  }
  if (type !== undefined && type !== null && typeof type !== 'string') {
    throw invalid('Quiz type must be a string.')
  }
  if (count !== undefined && count !== null
      && typeof count !== 'number' && typeof count !== 'string') {
    throw invalid('Question count must be a number.')
  }
  if (topics !== undefined && topics !== null && !Array.isArray(topics)) {
    throw invalid('Topics must be an array.')
  }
  const normalizedType = (type || 'multiple_choice')
    .toLowerCase()
    .replace(/ /g, '_')
    .replace('-', '_')
  const normalizedDifficulty = (difficulty || 'medium').toLowerCase()
  return {
    count: Math.min(30, Math.max(1, parseInt(count) || 10)),
    difficulty: ['easy', 'medium', 'hard'].includes(normalizedDifficulty)
      ? normalizedDifficulty
      : 'medium',
    topics: (Array.isArray(topics) ? topics : [])
      .filter((t) => typeof t === 'string' && t.trim()).slice(0, 10)
      .map((t) => t.trim().slice(0, 100)),
    type: ['multiple_choice', 'true_false', 'mixed'].includes(normalizedType)
      ? normalizedType
      : 'multiple_choice',
  }
}

exports.generateQuiz = async ({ userId, noteId, count, difficulty, topics, type }) => {
  // Throws a refundable 400 on non-string type/difficulty before any
  // database or AI work (the route also runs this ahead of quota).
  const clean = exports.validateGenerateInput({ count, difficulty, topics, type })

  if (!noteId) {
    throw Object.assign(
      new Error('A note must be selected to generate a quiz.'),
      { statusCode: 400 }
    )
  }

  const Note = require('../models/Note')
  const note = await Note.findOne({ _id: noteId, userId })
  if (!note) {
    throw Object.assign(new Error('Note not found.'), { statusCode: 404, refundQuota: true })
  }
  if (note.processingStatus !== 'ready') {
    throw Object.assign(
      new Error('Note is still processing. Please wait and try again.'),
      { statusCode: 400, refundQuota: true }
    )
  }

  // Ground questions in actual document excerpts sampled across the note,
  // with the summary and topics as supporting context.
  let excerptText = ''
  try {
    const NoteChunk = require('../models/NoteChunk')
    // Sample by position in chunk order, not by chunkIndex value:
    // indexes need not be contiguous from 0 after reprocessing, and
    // index-derived sampling often matched almost nothing.
    const chunkIds = await NoteChunk.find({ noteId: note._id, userId })
      .select('_id').sort({ chunkIndex: 1 }).lean()
    if (chunkIds.length > 0) {
      const positions = [...new Set([0, Math.floor(chunkIds.length / 4), Math.floor(chunkIds.length / 2),
        Math.floor((3 * chunkIds.length) / 4), chunkIds.length - 1])]
      const sampled = await NoteChunk.find({ _id: { $in: positions.map((p) => chunkIds[p]._id) }, userId })
        .select('text chunkIndex').sort({ chunkIndex: 1 }).lean()
      excerptText = sampled.map((c) => c.text).join('\n\n---\n\n').slice(0, 10000)
    }
  } catch (err) {
    logger.error('quiz_service_log', { message: 'Quiz excerpt sampling failed, using summary only:', error: err.message })
  }
  const context = [
    excerptText ? 'Document excerpts:\n' + excerptText : '',
    note.summary ? 'Summary:\n' + note.summary : '',
    note.extractedTopics?.length > 0
      ? 'Key topics covered: ' + note.extractedTopics.join(', ')
      : '',
  ].filter(Boolean).join('\n\n')

  if (!context || context.length < 50) {
    throw Object.assign(
      new Error('This note has insufficient content to generate a quiz.'),
      { statusCode: 400, refundQuota: true }
    )
  }

  const safeCount = clean.count
  const safeTopics = clean.topics
  const safeType = clean.type
  const finalDifficulty = clean.difficulty
  const prompt = buildQuizPrompt(context, safeCount, finalDifficulty, safeTopics, safeType)

  const { generateWithFallback } = require('./ai/geminiService')
  const { text: raw } = await generateWithFallback(prompt, { userId, endpoint: '/quizzes/generate', feature: 'quiz' })

  // Robust JSON parse: strip any accidental markdown fences
  let questions
  try {
    const clean = raw
      .replace(/```json/gi, '')
      .replace(/```/g, '')
      .trim()
    questions = JSON.parse(clean)
    if (!Array.isArray(questions)) throw new Error('Not an array')
    if (questions.length < 1) throw new Error('Empty array')
  } catch {
    throw Object.assign(
      new Error('Quiz generation produced an invalid format. Please try again.'),
      { statusCode: 500 }
    )
  }

  // Validate AI output strictly; never store a guessed correct answer,
  // a short set, wrong option shapes, or duplicate questions.
  questions = exports.validateQuestionSet(questions, safeCount, safeType, note.extractedTopics?.[0])

  const Quiz = require('../models/Quiz')
  const quiz = await Quiz.create({
    userId,
    noteId: note._id,
    noteTitle: note.title,
    title: `${note.title}: Quiz`,
    quizType: safeType,
    difficulty: finalDifficulty,
    targetTopics: safeTopics,
    questions,
    questionCount: questions.length,
  })

  return quiz
}


// Per-topic correct/total for a submission. Topic names are
// AI/PDF-controlled, so the breakdown is a Map: a topic named
// __proto__ or constructor is an ordinary key, never a write to
// Object.prototype (which used to poison the whole process).
exports.buildTopicScores = (questions, answersArray) => {
  const topicBreakdown = new Map() // topicName -> { correct, total }
  ;(questions || []).forEach((q, idx) => {
    const topic = q.topic || 'General Core'
    if (!topicBreakdown.has(topic)) topicBreakdown.set(topic, { correct: 0, total: 0 })
    const stats = topicBreakdown.get(topic)
    stats.total++
    if ((answersArray || [])[idx] === q.correctIndex) stats.correct++
  })
  return [...topicBreakdown.entries()].map(([topic, stats]) => ({
    topic,
    correct: stats.correct,
    total: stats.total,
  }))
}

exports.submitQuiz = async (userId, quizId, answers) => {
  const quiz = await Quiz.findOne({ _id: quizId, userId })
  if (!quiz) throw Object.assign(new Error('Quiz not found'), { statusCode: 404 })
  const existing = await QuizResult.findOne({ userId, quizId })
  if (existing) throw Object.assign(new Error('This quiz has already been submitted.'), { statusCode: 409 })

  // Map incoming answers object/array into a clean array of numbers
  const answersArray = quiz.questions.map((q, idx) => {
    const qId = q._id ? q._id.toString() : String(idx);
    let userAnswer = answers[qId] !== undefined ? answers[qId] : answers[idx];
    if (userAnswer === undefined || userAnswer === null || userAnswer === -1 || userAnswer === '') {
      return -1;
    }
    return typeof userAnswer === 'string' ? parseInt(userAnswer, 10) : Number(userAnswer);
  });

  const correctCount = quiz.questions.reduce(
    (sum, q, idx) => sum + (answersArray[idx] === q.correctIndex ? 1 : 0), 0)

  const score = Math.round((correctCount / quiz.questions.length) * 100)

  // Save QuizResult
  const topicScores = exports.buildTopicScores(quiz.questions, answersArray)

  let result
  try {
    result = await QuizResult.create({
      userId,
      quizId,
      answers: answersArray,
      score,
      topicScores
    })
  } catch (err) {
    // Concurrent double-submit: the unique index caught the second one.
    if (err?.code === 11000) {
      throw Object.assign(new Error('This quiz has already been submitted.'), { statusCode: 409 })
    }
    throw err
  }

  // Update TopicMastery atomically. The result is already committed, so
  // a mastery failure must not surface as a submit error (a retry would
  // only 409); log it instead of losing the learner's result response.
  await Promise.all(topicScores.map((ts) =>
    exports.recordTopicMastery(userId, ts).catch((err) => {
      logger.error('quiz_service_log', { message: `TopicMastery update failed for topic "${ts.topic}":`, error: err.message })
    })
  ))

  // Increment user's usage counts & streak using centralized model method
  await QuizResult.db.model('User').recordActivityFor(userId).catch(() => {})

  return result
}

// Older quizzes were titled with an em dash; show a colon instead.
const cleanTitle = (title) => (title || '').replace(/\s*\u2014\s*/g, ': ');
exports.cleanTitle = cleanTitle;

// Taking payload: never include correct answers or explanations.
exports.formatQuizForTaking = (quiz) => {
  if (!quiz) return null;
  const quizObj = quiz.toObject ? quiz.toObject() : quiz;
  const id = quizObj._id ? quizObj._id.toString() : quizObj.id;
  
  const formattedQuestions = (quizObj.questions || []).map((q, idx) => {
    const qId = q._id ? q._id.toString() : String(idx);
    const opts = (q.options || []).map((opt, oIdx) => ({
      id: String(oIdx),
      text: opt
    }));
    return {
      id: qId,
      _id: q._id || qId,
      questionText: q.text || '',
      options: opts,
      topic: q.topic || ''
    };
  });

  return {
    id,
    _id: id,
    title: cleanTitle(quizObj.title),
    quizType: quizObj.quizType,
    subject: cleanTitle(quizObj.title),
    targetTopics: quizObj.targetTopics || [],
    noteId: quizObj.noteId ? quizObj.noteId.toString() : null,
    questions: formattedQuestions
  };
};

// Backwards-compatible alias; also answer-free.
exports.formatQuiz = exports.formatQuizForTaking;

exports.formatQuizResult = (result, quiz) => {
  if (!result || !quiz) return null;
  const resultObj = result.toObject ? result.toObject() : result;
  const quizObj = quiz.toObject ? quiz.toObject() : quiz;

  let correct = 0;
  let incorrect = 0;
  let skipped = 0;

  const questionReview = (quizObj.questions || []).map((q, idx) => {
    const qId = q._id ? q._id.toString() : String(idx);
    const userAnswerIndex = resultObj.answers[idx];
    const isCorrect = userAnswerIndex === q.correctIndex;
    
    if (userAnswerIndex === undefined || userAnswerIndex === null || userAnswerIndex === -1) {
      skipped++;
    } else if (isCorrect) {
      correct++;
    } else {
      incorrect++;
    }

    return {
      id: qId,
      question: q.text || '',
      userAnswer: userAnswerIndex !== undefined && userAnswerIndex !== null ? String(userAnswerIndex) : '',
      correctAnswer: q.correctIndex !== undefined ? String(q.correctIndex) : '',
      isCorrect,
      explanation: q.explanation || ''
    };
  });

  const topicBreakdown = (resultObj.topicScores || []).map(ts => ({
    topic: ts.topic,
    correct: ts.correct,
    total: ts.total,
    score: ts.total > 0 ? Math.round((ts.correct / ts.total) * 100) : 0
  }));

  return {
    id: resultObj._id ? resultObj._id.toString() : resultObj.id,
    quizId: quizObj._id ? quizObj._id.toString() : quizObj.id,
    score: resultObj.score,
    correct,
    incorrect,
    skipped,
    timeTaken: resultObj.timeTaken || 0,
    completedAt: resultObj.completedAt,
    topicBreakdown,
    questionReview
  };
};
