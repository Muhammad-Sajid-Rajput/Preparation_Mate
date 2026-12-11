const mongoose = require('mongoose')
const ChatSession = require('../models/ChatSession')
const Note = require('../models/Note')
const { AI_SSE_HEARTBEAT_MS, AI_SSE_IDLE_TIMEOUT_MS } = require('../config/ai')

// A session document must stay far below MongoDB's 16MB limit: keep at
// most the newest MAX_MESSAGES messages, and cap each stored message.
// User text is already capped at 4000 chars by the route; assistant
// replies get a generous but finite cap here.
const MAX_MESSAGES = 200
const MAX_MESSAGE_CHARS = 20000
exports.MAX_MESSAGES = MAX_MESSAGES
exports.MAX_MESSAGE_CHARS = MAX_MESSAGE_CHARS

// List view: metadata and a short preview only, never full histories.
// Fetch one session (getSession) for its messages.
exports.getSessions = async (userId, noteId) => {
  const query = { userId: new mongoose.Types.ObjectId(userId.toString()) }
  if (noteId !== undefined) {
    if (noteId === 'null' || noteId === 'none' || !noteId) {
      query.noteId = null
    } else if (mongoose.Types.ObjectId.isValid(noteId.toString())) {
      query.noteId = new mongoose.Types.ObjectId(noteId.toString())
    } else {
      return []
    }
  }
  const sessions = await ChatSession.aggregate([
    { $match: query },
    { $sort: { lastUpdated: -1 } },
    { $limit: 100 },
    { $project: {
      title: 1,
      noteId: 1,
      noteTitle: 1,
      lastUpdated: 1,
      createdAt: 1,
      updatedAt: 1,
      messageCount: { $size: { $ifNull: ['$messages', []] } },
      lastMessagePreview: {
        $substrCP: [
          { $ifNull: [{ $arrayElemAt: ['$messages.content', -1] }, ''] },
          0, 120,
        ],
      },
    } },
  ])
  return sessions.map((s) => ({ ...s, id: s._id.toString() }))
}

exports.getSession = async (userId, sessionId) => {
  const session = await ChatSession.findOne({ _id: sessionId, userId }).lean()
  if (!session) return null
  // Legacy sessions may hold more than the cap; return the newest slice.
  return {
    ...session,
    id: session._id.toString(),
    messages: (session.messages || []).slice(-MAX_MESSAGES),
  }
}

// Persist update for one exchange: append both messages, trim to the
// newest MAX_MESSAGES, cap stored lengths.
exports.buildMessagePushUpdate = (message, fullText, sources, title) => ({
  $push: {
    messages: {
      $each: [
        { role: 'user', content: String(message).slice(0, MAX_MESSAGE_CHARS), createdAt: new Date() },
        {
          role: 'assistant',
          content: String(fullText || '').slice(0, MAX_MESSAGE_CHARS),
          sources,
          createdAt: new Date(),
        },
      ],
      $slice: -MAX_MESSAGES,
    },
  },
  $set: { lastUpdated: new Date(), title },
})

exports.createSession = async (userId, noteId) => {
  let title = 'New Conversation'
  let noteTitle = null
  if (noteId) {
    const note = await Note.findOne({ _id: noteId, userId })
    if (!note) throw Object.assign(new Error('Note not found'), { statusCode: 404 })
    title = `Q&A: ${note.title}`
    noteTitle = note.title
  }

  const session = await ChatSession.create({
    userId,
    title,
    noteId: noteId || null,
    noteTitle,
    messages: []
  })
  return session
}

exports.streamMessage = async (res, sessionId, message, userId, noteId) => {
  // Ownership checks before streaming starts, so callers get a real 404.
  const ownedSession = await ChatSession.findOne({ _id: sessionId, userId })
  if (!ownedSession) throw Object.assign(new Error('Session not found'), { statusCode: 404, refundQuota: true })
  if (noteId) {
    const ownedNote = await Note.findOne({ _id: noteId, userId }).select('_id')
    if (!ownedNote) throw Object.assign(new Error('Note not found'), { statusCode: 404, refundQuota: true })
  }

  // SSE headers
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()

  let clientGone = false
  const send = (data) => { if (!clientGone) res.write(`data: ${JSON.stringify(data)}\n\n`) }
  // Heartbeat comments keep proxies from killing an idle SSE socket
  // while the provider is thinking; clients ignore comment lines.
  const heartbeat = setInterval(() => {
    if (!clientGone) res.write(': heartbeat\n\n')
  }, AI_SSE_HEARTBEAT_MS)
  if (heartbeat.unref) heartbeat.unref()
  res.on('close', () => { clientGone = true; clearInterval(heartbeat) })
  const start = Date.now()
  let fullText = ''
  let sources = []

  try {
    const { embedText } = require('./ai/embeddingService')
    const NoteChunk = require('../models/NoteChunk')
    const Note = require('../models/Note')

    // ── 1. Get context note info ──────────────────────────
    let contextNote = null
    if (noteId) {
      contextNote = await Note.findOne({ _id: noteId, userId })
        .select('title extractedTopics summary processingStatus')
    }

    // ── 2. Embed the user query ───────────────────────────
    const queryVector = await embedText(message, { userId, endpoint: '/chat/message', feature: 'chat' })

    // ── 3. Retrieve relevant chunks (Atlas, manual fallback, thresholded) ──
    const { retrieveRelevantChunks } = require('./rag/retrievalService')
    let chunks = await retrieveRelevantChunks(userId, noteId || null, queryVector, { limit: 5 })

    // Resolve note titles for citations
    const noteIds = [...new Set(chunks.map(c => c.noteId?.toString()).filter(Boolean))]
    const titleById = {}
    if (noteIds.length > 0) {
      const notes = await Note.find({ _id: { $in: noteIds }, userId }).select('title').lean()
      notes.forEach(n => { titleById[n._id.toString()] = n.title })
    }
    chunks = chunks.map(c => ({ ...c, noteTitle: titleById[c.noteId?.toString()] }))

    // Summary fallback only when a specific note was selected and no chunk
    // cleared the relevance threshold. Labelled as a summary, not a section.
    if (chunks.length === 0 && contextNote?.summary && contextNote.processingStatus === 'ready') {
      chunks = [{
        text: contextNote.summary,
        noteTitle: contextNote.title,
        noteId: noteId,
        chunkIndex: null,
        isSummary: true,
      }]
    }

    // ── 4. Build sources list: honest section numbers, deduplicated ──
    const seenSources = new Set()
    sources = []
    for (const c of chunks) {
      const section = typeof c.chunkIndex === 'number' ? c.chunkIndex + 1 : null
      const key = `${c.noteId?.toString()}|${section}|${c.isSummary ? 'summary' : ''}`
      if (seenSources.has(key)) continue
      seenSources.add(key)
      sources.push({
        title: c.noteTitle || 'Your notes',
        section,
        isSummary: !!c.isSummary,
        noteId: c.noteId?.toString(),
      })
    }

    const retrievedContext = chunks.map(c => c.text).join('\n\n---\n\n')

    // ── 5. Get session history ────────────────────────────
    const ChatSession = require('../models/ChatSession')
    const session = await ChatSession.findOne({ _id: sessionId, userId })
    const history = (session?.messages ?? [])
      .slice(-8)
      .map(m => ({ role: m.role, content: m.content }))

    // ── 6. Build system prompt ────────────────────────────
    let systemPrompt

    if (retrievedContext.length > 100) {
      systemPrompt = `You are an intelligent study assistant for a university student.

IMPORTANT: Base your answer primarily on the student's notes provided below.
If the answer is in the notes, use that information directly and cite it.
If the question goes beyond the notes, supplement with your knowledge but 
clearly say "This goes beyond your notes, but generally..."

${contextNote ? `SUBJECT: ${contextNote.title}
KEY TOPICS: ${contextNote.extractedTopics?.join(', ') || 'Not specified'}` : ''}

RELEVANT EXCERPTS FROM STUDENT NOTES:
${retrievedContext}

Instructions:
- Answer clearly and educationally
- Use examples from the notes when possible
- Be concise — maximum 3-4 paragraphs
- If explaining a concept, structure it clearly
- Do not say "according to your notes" repeatedly — just answer naturally`
    } else {
      // No relevant chunks found — still helpful but honest
      systemPrompt = `You are an intelligent study assistant for a university student.
${contextNote
          ? `The student has uploaded a note titled "${contextNote.title}" covering: ${contextNote.extractedTopics?.join(', ') || 'various topics'}.
However, the specific answer to this question was not found in those notes.
Answer from your general knowledge and mention that this topic may not be covered in the uploaded material.`
          : `The student has not selected a specific note. Answer from your general knowledge as a helpful study assistant.`}

Be clear, educational, and concise.`
    }

    // ── 7. Build full message array ───────────────────────
    const messages = [
      { role: 'system', content: systemPrompt },
      ...history,
      { role: 'user', content: message },
    ]

    // ── 8. Stream via Groq with key rotation ──────────────
    const { createChatCompletion } = require('../config/groq')

    let stream
    try {
      stream = await createChatCompletion(messages, { stream: true })
    } catch (groqErr) {
      send({ type: 'error', content: groqErr.code === 'AI_DAILY_SPEND_CEILING'
        ? groqErr.message
        : 'AI temporarily unavailable. Please try again in a moment.' })
      res.write('data: [DONE]\n\n')
      res.end()
      return
    }

    // Idle timeout: a stream that produces nothing for this long is
    // dead, not slow. Surface an honest error instead of hanging the
    // socket (and the reserved quota) forever. Partial text is not
    // persisted as a completed answer.
    const iterator = stream[Symbol.asyncIterator]()
    for (;;) {
      if (clientGone) break
      let timer
      const idle = new Promise((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(
          new Error('AI response timed out. Please try again in a moment.'),
          { statusCode: 504, code: 'AI_SSE_IDLE_TIMEOUT' }
        )), AI_SSE_IDLE_TIMEOUT_MS)
        if (timer.unref) timer.unref()
      })
      let next
      try {
        next = await Promise.race([iterator.next(), idle])
      } finally {
        clearTimeout(timer)
      }
      if (next.done) break
      const token = next.value.choices[0]?.delta?.content || ''
      if (token) {
        fullText += token
        send({ type: 'text', content: token })
      }
    }
    if (clientGone) return

    // ── 9. Send sources after text ────────────────────────
    if (sources.length > 0) {
      send({ type: 'sources', content: sources })
    }

    send({ type: 'done' })
    res.write('data: [DONE]\n\n')

    // ── 10. Auto-title session on first message ───────────
    const isFirstMessage = !session?.messages?.length
    const sessionTitle = isFirstMessage
      ? message.slice(0, 60)
      : session?.title

    // ── 11. Persist to session (capped, oldest trimmed) ──
    await ChatSession.findOneAndUpdate(
      { _id: sessionId, userId },
      exports.buildMessagePushUpdate(message, fullText, sources, sessionTitle)
    )

    // Increment user's usage counts & streak using centralized model method
    const User = require('../models/User')
    await User.recordActivityFor(userId).catch(() => {})

    const ApiUsageLog = require('../models/ApiUsageLog')
    await ApiUsageLog.create({
      provider: 'groq', model: require('../config/ai').GROQ_MAIN_MODEL,
      endpoint: '/chat/message', userId,
      durationMs: Date.now() - start, status: 'success',
    }).catch(() => { })

  } catch (err) {
    send({ type: 'error', content: err.message || 'Something went wrong.' })
    res.write('data: [DONE]\n\n')

    const ApiUsageLog = require('../models/ApiUsageLog')
    await ApiUsageLog.create({
      provider: 'groq', endpoint: '/chat/message', userId,
      durationMs: Date.now() - start, status: 'error',
      errorMessage: err.message,
    }).catch(() => { })
  } finally {
    clearInterval(heartbeat)
    if (!clientGone) res.end()
  }
}

exports.deleteSession = async (userId, sessionId) => {
  return ChatSession.deleteOne({ _id: sessionId, userId })
}
