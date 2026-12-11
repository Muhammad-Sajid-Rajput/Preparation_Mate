const Note = require('../models/Note')
const NoteChunk = require('../models/NoteChunk')
const pdfParser = require('../utils/pdfParser')
const { chunkText } = require('./rag/chunkService')
const { generateWithFallback } = require('./ai/geminiService')
const { embedTexts } = require('./ai/embeddingService')
const fileUploader = require('./storage/cloudinaryService')

exports.createNote = async (userId, title, fileBuffer, filename, subject = '') => {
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

  // 3. Create note in pending state; clean up the upload if this fails.
  let note
  try {
    note = await Note.create({
      userId,
      title,
      fileUrl: uploaded.url,
      publicId: uploaded.publicId,
      resourceType: uploaded.resourceType,
      deliveryType: uploaded.deliveryType,
      subject: subject || '',
      pageCount,
      extractedText: text,
      processingStatus: 'pending'
    })
  } catch (err) {
    await fileUploader.deleteFile(uploaded.publicId, uploaded.resourceType, uploaded.deliveryType).catch(() => {})
    err.refundQuota = true
    throw err
  }

  // 4. Process background tasks
  processNoteInBackground(note, text).catch(err => {
    console.error(`Error processing note ${note._id} in background:`, err)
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
  try {
    // A. Chunks and embeddings
    const chunks = chunkText(text)
    if (chunks.length > 0) {
      const embeddings = await embedTexts(chunks, { userId: note.userId, endpoint: '/notes/upload', feature: 'pdf' })
      const chunkDocs = chunks.map((chunkText, index) => ({
        noteId: note._id,
        userId: note.userId,
        chunkIndex: index,
        text: chunkText,
        embedding: embeddings[index]
      }))
      await NoteChunk.insertMany(chunkDocs)
    }

    // B. AI Summary and Topics
    let summary
    let topics

    {
      const summaryPrompt = `Analyze the following text from a study document. Provide a summary of key takeaways and topics based on these excerpts sampled from across the document:\n\n${sampleAcrossDocument(text, 12000)}`
      const { text: summaryRaw } = await generateWithFallback(summaryPrompt, { userId: note.userId, endpoint: '/notes/upload', feature: 'pdf' })
      summary = summaryRaw

      const topicsPrompt = `Analyze the following text and extract 3 to 6 major topics/concepts discussed. Return ONLY a JSON array of strings containing the topics:\n\n${sampleAcrossDocument(text, 6000)}`
      const { text: topicsRaw } = await generateWithFallback(topicsPrompt, { userId: note.userId, endpoint: '/notes/upload', feature: 'pdf' })
      const topicsText = topicsRaw
      try {
        const cleanedText = topicsText.replace(/```json/g, '').replace(/```/g, '').trim()
        topics = JSON.parse(cleanedText)
      } catch (e) {
        topics = topicsText.split(',').map(t => t.trim()).filter(Boolean)
      }
    }

    if (!summary || !Array.isArray(topics) || topics.length === 0) {
      throw new Error('AI note processing returned an invalid result')
    }

    // C. Update note details
    note.summary = summary
    note.extractedTopics = topics
    note.chunkCount = chunks.length
    note.processingStatus = 'ready'
    await note.save()
  } catch (err) {
    note.processingStatus = 'failed'
    await note.save()
    throw err;
  }
}

exports.deleteNote = async (noteId, userId) => {
  const note = await Note.findOne({ _id: noteId, userId })
  if (!note) return null

  // Delete from Cloudinary
  if (note.publicId) {
    await fileUploader.deleteFile(note.publicId, note.resourceType, note.deliveryType)
  }

  // Delete chunk database records and detach references from other records
  await NoteChunk.deleteMany({ noteId })
  const ChatSession = require('../models/ChatSession')
  const Quiz = require('../models/Quiz')
  const Task = require('../models/Task')
  await Promise.all([
    ChatSession.updateMany({ noteId, userId }, { $set: { noteId: null, noteTitle: null } }),
    Quiz.updateMany({ noteId, userId }, { $set: { noteId: null } }),
    Task.updateMany({ sourceNoteId: noteId, userId }, { $set: { sourceNoteId: null } }),
  ])

  // Delete note
  await Note.deleteOne({ _id: noteId })
  return note
}
