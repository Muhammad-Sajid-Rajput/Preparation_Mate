const mongoose = require('mongoose')

const noteSchema = new mongoose.Schema({
  userId:          { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  title:           { type: String, required: true, maxlength: 200 },
  fileUrl:          { type: String, required: true },
  publicId:         { type: String, required: true },
  resourceType:     { type: String, enum: ['image','raw'], default: 'image' },
  deliveryType:     { type: String, enum: ['public','authenticated'], default: 'public' },
  subject:          { type: String, default: '' },
  // SHA-256 of the uploaded file bytes. Legacy notes have none until
  // scripts/backfill-note-hashes.js fills them in.
  fileHash:         { type: String, maxlength: 64 },
  pageCount:       { type: Number, required: true },
  extractedText:   String,
  summary:         String,
  extractedTopics: [String],
  chunkCount:      { type: Number, default: 0 },
  embeddingModel:  String,
  embeddingDimensions: Number,
  processingStatus:{ type: String, enum: ['pending','ready','failed'], default: 'pending' },
}, { timestamps: true })

noteSchema.index({ userId: 1, createdAt: -1 })
// Ready-note lookups for retrieval and planner suggestions.
noteSchema.index({ userId: 1, processingStatus: 1 })
// Stale-pending sweeper scan.
noteSchema.index({ processingStatus: 1, updatedAt: 1 })
// One copy of a file per user. Partial so legacy notes without a hash
// (field absent) never collide with each other.
noteSchema.index(
  { userId: 1, fileHash: 1 },
  { unique: true, partialFilterExpression: { fileHash: { $type: 'string' } } }
)

module.exports = mongoose.model('Note', noteSchema)
