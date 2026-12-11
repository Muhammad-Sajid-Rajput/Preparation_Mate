const mongoose = require('mongoose')

const apiUsageLogSchema = new mongoose.Schema({
  provider:     { type: String, enum: ['gemini','groq'], required: true },
  model:        { type: String },
  endpoint:     { type: String, required: true },
  feature:      { type: String },
  userId:       { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  tokensUsed:   Number,
  promptTokens: Number,
  completionTokens: Number,
  // True when tokensUsed is a character-based estimate because the
  // provider returned no usage (embeddings, some streams, failures).
  tokensEstimated: { type: Boolean, default: false },
  attempts:     { type: Number, default: 1 },
  durationMs:   { type: Number, required: true },
  status:       { type: String, enum: ['success','error'], required: true },
  errorMessage: String,
  createdAt:    { type: Date, default: Date.now },
})

// TTL: auto-delete after 30 days
apiUsageLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 2592000 })
apiUsageLogSchema.index({ provider: 1, createdAt: -1 })
apiUsageLogSchema.index({ userId: 1, createdAt: -1 })
apiUsageLogSchema.index({ feature: 1, createdAt: -1 })
apiUsageLogSchema.index({ status: 1, createdAt: -1 })

module.exports = mongoose.model('ApiUsageLog', apiUsageLogSchema)
