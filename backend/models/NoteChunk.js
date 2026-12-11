const mongoose = require('mongoose')

const noteChunkSchema = new mongoose.Schema({
  noteId:     { type: mongoose.Schema.Types.ObjectId, ref: 'Note', required: true },
  userId:     { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  chunkIndex: { type: Number, required: true },
  text:       { type: String, required: true },
  embedding:  { type: [Number], required: true }, // vector from the embedding model below
  // Embedding versioning: retrieval must never compare vectors from
  // different models or dimensions. Legacy chunks predate these
  // fields and are treated as unknown-version (see retrievalService).
  embeddingModel: String,
  embeddingDimensions: Number,
}, { timestamps: true })

noteChunkSchema.index({ noteId: 1, chunkIndex: 1 })
noteChunkSchema.index({ userId: 1, noteId: 1 })
noteChunkSchema.index({ userId: 1, embeddingModel: 1 })

module.exports = mongoose.model('NoteChunk', noteChunkSchema)
