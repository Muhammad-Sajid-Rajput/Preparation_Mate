const { logger } = require('../utils/logger')
const crypto = require('crypto')
const Note = require('../models/Note')
const NoteChunk = require('../models/NoteChunk')
const pdfParser = require('../utils/pdfParser')
const { chunkText } = require('./rag/chunkService')
const { generateWithFallback } = require('./ai/geminiService')
const { embedTexts, selectChunksToEmbed } = require('./ai/embeddingService')
const fileUploader = require('./storage/cloudinaryService')
const { EMBED_MODEL } = require('../config/ai')
const { delimitUntrusted, DATA_ONLY_INSTRUCTION } = require('../utils/promptData')
const { createLimiter } = require('../utils/concurrency')
const { invalidateReadyNoteCache } = require('./rag/retrievalService')

// A note still pending this long after its last update is stuck: the
// process that owned it died (restart/deploy) or hung. The sweeper marks
// such notes failed instead of leaving them pending forever. It does not
// requeue: reprocessing would spend AI quota the user did not reserve.
const STALE_PENDING_MS = 30 * 60 * 1000
exports.STALE_PENDING_MS = STALE_PENDING_MS

const stalePendingFilter = (now = new Date()) => ({
  processingStatus: 'pending',
  updatedAt: { $lt: new Date(now.getTime() - STALE_PENDING_MS) },
})

// Processing concurrency cap. Uploads used to fire one unbounded
// background pipeline each (up to 100 embedding calls plus two
// generations), so a burst of uploads multiplied provider load and
// memory. At most this many notes process at once; the rest queue
// in arrival order and stay honestly pending.
const NOTE_PROCESSING_CONCURRENCY = Math.min(8, Math.max(1,
  parseInt(process.env.NOTE_PROCESSING_CONCURRENCY, 10) || 2))
const processingLimiter = createLimiter(NOTE_PROCESSING_CONCURRENCY)
exports.NOTE_PROCESSING_CONCURRENCY = NOTE_PROCESSING_CONCURRENCY

// Heartbeat: while a note is queued or processing, touch updatedAt
// every minute so the 30-minute sweeper only claims notes whose
// owner process actually died, never slow-but-alive work. The update
// is conditional on pending, so it cannot resurrect a deleted or
// finished note.
const HEARTBEAT_MS = 60 * 1000
const startHeartbeat = (note) => {
  const timer = setInterval(() => {
    Note.updateOne(
      { _id: note._id, userId: note.userId, processingStatus: 'pending' },
      { $set: { updatedAt: new Date() } }
    ).catch(() => {})
  }, HEARTBEAT_MS)
  if (timer.unref) timer.unref()
  return () => clearInterval(timer)
}

// One queued/running pipeline per note: a duplicate enqueue (double
// reprocess click racing the conditional flip, revive racing create)
// is dropped instead of embedding the same note twice.
const enqueuedNoteIds = new Set()
const enqueueNoteProcessing = (note, text) => {
  const key = String(note._id)
  if (enqueuedNoteIds.has(key)) return Promise.resolve({ duplicate: true })
  enqueuedNoteIds.add(key)
  const stopHeartbeat = startHeartbeat(note)
  return processingLimiter.run(() => processNoteInBackground(note, text))
    .finally(() => {
      stopHeartbeat()
      enqueuedNoteIds.delete(key)
      invalidateReadyNoteCache(note.userId)
    })
}
exports.enqueueNoteProcessing = enqueueNoteProcessing

// Mark stale pending notes failed and delete any chunks they managed to
// write, so orphan chunks from a dead pipeline are never retrieved.
// Each note is claimed with a conditional update, so a note that finished
// (or was deleted) between the scan and the claim is left alone.
exports.sweepStalePendingNotes = async (now = new Date()) => {
  const stale = await Note.find(stalePendingFilter(now)).select('_id userId').limit(100).lean()
  let swept = 0
  for (const { _id, userId } of stale) {
    const claimed = await Note.findOneAndUpdate(
      { _id, ...stalePendingFilter(now) },
      { $set: { processingStatus: 'failed' } },
      { returnDocument: 'after' }
    )
    if (!claimed) continue
    await NoteChunk.deleteMany({ noteId: _id })
    invalidateReadyNoteCache(userId)
    swept++
  }
  if (swept > 0) logger.info('note_service_log', { message: `[notes] Sweeper marked ${swept} stale pending note(s) failed` })
  return swept
}

// Duplicate prevention: identity is the file bytes, not the name or
// page count. The hash is checked before parsing, Cloudinary, or any AI
// work, and the reserved quota unit is refunded on a duplicate.
exports.hashFile = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex')

const duplicateError = (existing) => Object.assign(
  new Error('You already uploaded this file.'),
  {
    statusCode: 409,
    code: 'DUPLICATE_NOTE',
    refundQuota: true,
    existing: {
      id: String(existing._id),
      title: existing.title,
      processingStatus: existing.processingStatus,
      createdAt: existing.createdAt || null,
    },
  }
)
exports.duplicateError = duplicateError

exports.createNote = async (userId, title, fileBuffer, filename, subject = '') => {
  const fileHash = exports.hashFile(fileBuffer)
  const existing = await Note.findOne({ userId, fileHash })
    .select('title processingStatus createdAt publicId resourceType deliveryType')
  // A ready or still-processing copy blocks. A failed copy does not:
  // re-uploading the same file retries it in place below.
  if (existing && existing.processingStatus !== 'failed') throw duplicateError(existing)

  // 1. Extract text first, so a parse failure never leaves an uploaded orphan.
  const { text, pageCount } = await pdfParser.extractText(fileBuffer)
  if (!text || text.length > 500000) {
    throw Object.assign(
      new Error('This document is too large to process. Please upload a smaller file.'),
      { statusCode: 400, refundQuota: true }
    )
  }

  // 2. Upload to Cloudinary (private, authenticated delivery). A storage
  // failure is before any AI work, so the reserved pdf unit is refunded.
  let uploaded
  try {
    uploaded = await fileUploader.uploadFile(fileBuffer, 'notes', filename || `${title}.pdf`)
  } catch (err) {
    err.refundQuota = true
    throw err
  }

  // 3. Create the note in pending state, or revive the failed copy.
  // Clean up the new upload if this fails. A duplicate-key error means
  // a simultaneous upload of the same file won the race: report that
  // note as the existing copy instead of a generic failure.
  let note
  try {
    if (existing) {
      const oldPublicId = existing.publicId
      const oldResourceType = existing.resourceType
      const oldDeliveryType = existing.deliveryType
      note = await Note.findOneAndUpdate(
        { _id: existing._id, userId, fileHash, processingStatus: 'failed' },
        { $set: {
          title,
          fileUrl: uploaded.url,
          publicId: uploaded.publicId,
          resourceType: uploaded.resourceType,
          deliveryType: uploaded.deliveryType,
          subject: subject || '',
          pageCount,
          extractedText: text,
          summary: undefined,
          extractedTopics: [],
          chunkCount: 0,
          processingStatus: 'pending',
        } },
        { returnDocument: 'after' }
      )
      if (!note) {
        // The failed copy changed state under us (retry or delete race).
        const current = await Note.findOne({ userId, fileHash })
          .select('title processingStatus createdAt')
        if (current && current.processingStatus !== 'failed') throw duplicateError(current)
        throw Object.assign(new Error('This note changed while uploading. Please try again.'),
          { statusCode: 409, refundQuota: true })
      }
      // Old stored file is replaced; remove it best-effort.
      if (oldPublicId && oldPublicId !== uploaded.publicId) {
        await fileUploader.deleteFile(oldPublicId, oldResourceType, oldDeliveryType).catch(() => {})
      }
    } else {
      note = await Note.create({
        userId,
        title,
        fileUrl: uploaded.url,
        publicId: uploaded.publicId,
        resourceType: uploaded.resourceType,
        deliveryType: uploaded.deliveryType,
        subject: subject || '',
        fileHash,
        pageCount,
        extractedText: text,
        processingStatus: 'pending'
      })
    }
  } catch (err) {
    await fileUploader.deleteFile(uploaded.publicId, uploaded.resourceType, uploaded.deliveryType).catch(() => {})
    if (err.code === 11000) {
      const winner = await Note.findOne({ userId, fileHash })
        .select('title processingStatus createdAt')
      if (winner) throw duplicateError(winner)
    }
    if (!err.refundQuota) err.refundQuota = true
    throw err
  }

  // 4. Process background tasks (concurrency-capped queue)
  enqueueNoteProcessing(note, text).catch(err => {
    logger.error('note_service_log', { message: `Error processing note ${note._id} in background:`, error: err })
  })

  return note
}


// Sample excerpts from the start, middle, and end so summaries and topics
// reflect the whole document, not only its first pages.
function sampleAcrossDocument(text, budget) {
  if (text.length <= budget) return text
  const third = Math.floor(budget / 3)
  const mid = Math.floor(text.length / 2)
  return [
    text.substring(0, third),
    text.substring(mid - Math.floor(third / 2), mid + Math.ceil(third / 2)),
    text.substring(text.length - third),
  ].join('\n\n[... excerpt ...]\n\n')
}

async function processNoteInBackground(note, text) {
  // The note may be deleted (or swept to failed) while AI work is in
  // flight. Every write below is conditional on the note still existing,
  // still belonging to the user, and still being pending, so a deleted
  // note is never resurrected and its chunks never survive it.
  const stillPending = () => Note.exists({
    _id: note._id, userId: note.userId, processingStatus: 'pending',
  })
  const cleanupChunks = () => NoteChunk.deleteMany({ noteId: note._id }).catch(() => {})

  try {
    if (!(await stillPending())) return { aborted: true }

    // A. Chunks and embeddings. One PDF is one quota unit, so embedded
    // chunks are capped (AI_MAX_EMBED_CHUNKS_PER_NOTE, default 100) and
    // sampled evenly across the document past the cap. Stored chunks
    // keep their original index, and chunkCount below is the stored
    // count, so citations and counts stay honest about coverage.
    const chunks = chunkText(text)
    let embeddingDimensions = null
    const selectedChunks = selectChunksToEmbed(chunks)
    if (selectedChunks.length > 0) {
      const embeddings = await embedTexts(
        selectedChunks.map((c) => c.text),
        { userId: note.userId, endpoint: '/notes/upload', feature: 'pdf' }
      )
      embeddingDimensions = Array.isArray(embeddings[0]) ? embeddings[0].length : null
      if (!(await stillPending())) {
        await cleanupChunks()
        return { aborted: true }
      }
      const chunkDocs = selectedChunks.map((chunk, i) => ({
        noteId: note._id,
        userId: note.userId,
        chunkIndex: chunk.index,
        text: chunk.text,
        embedding: embeddings[i],
        embeddingModel: EMBED_MODEL,
        embeddingDimensions: Array.isArray(embeddings[i]) ? embeddings[i].length : null,
      }))
      // Reprocess/revive cleanup: remove any chunks from a previous
      // run before inserting the new set, so duplicates never
      // accumulate and citations cannot drift to stale excerpts.
      // Done after embeddings succeed, right before the insert, to
      // keep the no-chunks window as small as possible.
      await NoteChunk.deleteMany({ noteId: note._id })
      if (!(await stillPending())) {
        await cleanupChunks()
        return { aborted: true }
      }
      await NoteChunk.insertMany(chunkDocs)
    } else {
      // No chunks this run: stale chunks from a previous run must
      // not stay retrievable under a ready note with chunkCount 0.
      await NoteChunk.deleteMany({ noteId: note._id })
    }

    // B. AI Summary and Topics
    const summaryPrompt = `Analyze the text from a study document inside the data block. The document can be from any field or level, for example school, university, medicine, law, business, engineering, or arts. Provide a summary of key takeaways and topics based on these excerpts sampled from across the document. Format it as clean markdown: a short opening paragraph, then a '### Key Topics Covered' heading on its own line, then a numbered list with one topic per line, each starting with the topic name in bold followed by one or two sentences. Put every heading and every list item on its own line. ${DATA_ONLY_INSTRUCTION}\n\n${delimitUntrusted('document excerpts', sampleAcrossDocument(text, 12000))}`
    const { text: summary } = await generateWithFallback(summaryPrompt, { userId: note.userId, endpoint: '/notes/upload', feature: 'pdf' })

    const topicsPrompt = `Analyze the text inside the data block and extract 3 to 6 major topics or concepts discussed, whatever the field or level of the document. Return ONLY a JSON array of strings containing the topics. ${DATA_ONLY_INSTRUCTION}\n\n${delimitUntrusted('document excerpts', sampleAcrossDocument(text, 6000))}`
    const { text: topicsRaw } = await generateWithFallback(topicsPrompt, { userId: note.userId, endpoint: '/notes/upload', feature: 'pdf' })
    let topics
    try {
      const cleanedText = topicsRaw.replace(/```json/g, '').replace(/```/g, '').trim()
      topics = JSON.parse(cleanedText)
    } catch {
      topics = topicsRaw.split(',').map(t => t.trim()).filter(Boolean)
    }

    // AI output is untrusted input to later prompts: cap count and length.
    topics = (Array.isArray(topics) ? topics : [])
      .filter((t) => typeof t === 'string' && t.trim())
      .slice(0, 10)
      .map((t) => t.trim().slice(0, 100))
    if (!summary || topics.length === 0) {
      throw new Error('AI note processing returned an invalid result')
    }

    // C. Mark ready, but only if the note is still there and pending.
    // A plain note.save() here would resurrect a note deleted mid-flight.
    const updated = await Note.findOneAndUpdate(
      { _id: note._id, userId: note.userId, processingStatus: 'pending' },
      { $set: {
        summary,
        extractedTopics: topics,
        chunkCount: selectedChunks.length,
        embeddingModel: EMBED_MODEL,
        embeddingDimensions,
        processingStatus: 'ready',
      } },
      { returnDocument: 'after' }
    )
    if (!updated) {
      await cleanupChunks()
      return { aborted: true }
    }
    return { ready: true }
  } catch (err) {
    // Failed notes keep no chunks: partial embeddings must not stay
    // retrievable. The status flip is conditional for the same reason
    // as the ready flip above (no resurrection after delete).
    await cleanupChunks()
    await Note.findOneAndUpdate(
      { _id: note._id, userId: note.userId, processingStatus: 'pending' },
      { $set: { processingStatus: 'failed' } }
    ).catch(() => {})
    throw err
  }
}
exports.processNoteInBackground = processNoteInBackground

exports.deleteNote = async (noteId, userId) => {
  const note = await Note.findOne({ _id: noteId, userId })
  if (!note) return null

  // Delete the note record first. The UI removes the card
  // optimistically, so while slow cleanup (Cloudinary network call,
  // chunk sweep) ran before this line, a page refresh in that window
  // listed the note again and it only vanished on the next refresh.
  // Cleanup after this point is best-effort: a failure leaves an
  // orphan file or chunks, never a resurrected note.
  await Note.deleteOne({ _id: noteId })
  invalidateReadyNoteCache(userId)

  const ChatSession = require('../models/ChatSession')
  const Quiz = require('../models/Quiz')
  const Task = require('../models/Task')
  const cleanup = [
    NoteChunk.deleteMany({ noteId }),
    // Chats about this note go with it. General chats (noteId null)
    // and chats about other notes are untouched.
    ChatSession.deleteMany({ noteId, userId }).then((result) => {
      if (result?.deletedCount) {
        logger.info('note_service_log', { message: `[notes] deleted ${result.deletedCount} chat session(s) for note ${noteId}` })
      }
      return result
    }),
    Quiz.updateMany({ noteId, userId }, { $set: { noteId: null } }),
    Task.updateMany({ sourceNoteId: noteId, userId }, { $set: { sourceNoteId: null } }),
  ]
  if (note.publicId) {
    cleanup.push(fileUploader.deleteFile(note.publicId, note.resourceType, note.deliveryType))
  }
  const results = await Promise.allSettled(cleanup)
  for (const result of results) {
    if (result.status === 'rejected') {
      logger.error('note_service_log', { message: `[notes] cleanup after deleting note ${noteId} failed:`, error: result.reason?.message || result.reason })
    }
  }
  return note
}

// Reprocess a failed note from its stored extracted text. The flip to
// pending is conditional on failed, so double clicks cannot run twice.
exports.reprocessNote = async (noteId, userId) => {
  const note = await Note.findOneAndUpdate(
    { _id: noteId, userId, processingStatus: 'failed' },
    { $set: { processingStatus: 'pending' } },
    { returnDocument: 'after' }
  )
  if (!note) return null
  enqueueNoteProcessing(note, note.extractedText || '').catch(err => {
    logger.error('note_service_log', { message: `Error reprocessing note ${note._id} in background:`, error: err })
  })
  return note
}

exports._test = { processingLimiter, HEARTBEAT_MS, enqueuedNoteIds }
