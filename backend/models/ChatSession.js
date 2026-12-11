const mongoose = require('mongoose')

const chatSessionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  title:  { type: String, default: 'New conversation' },
  noteId: { type: mongoose.Schema.Types.ObjectId, ref: 'Note' },
  noteTitle: { type: String },
  messages: [{
    role:      { type: String, enum: ['user','assistant'] },
    content:   { type: String, maxlength: 20000 },
    sources:   [{ title: String, section: Number, excerpt: Number, isSummary: Boolean, page: Number, noteId: String }],
    createdAt: { type: Date, default: Date.now },
  }],
  lastUpdated: { type: Date, default: Date.now },
}, { timestamps: true })

// Service trims on every append; this guards direct document writes.
chatSessionSchema.path('messages').validate(
  (messages) => !messages || messages.length <= 200,
  'Chat session message limit reached'
)

chatSessionSchema.index({ userId: 1, lastUpdated: -1 })
chatSessionSchema.index({ userId: 1, noteId: 1, lastUpdated: -1 })

module.exports = mongoose.model('ChatSession', chatSessionSchema)
