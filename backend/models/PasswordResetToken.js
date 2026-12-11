const mongoose = require('mongoose')

const passwordResetTokenSchema = new mongoose.Schema({
  user_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  token_hash: {
    type: String,
    required: true,
    unique: true,
  },
  created_at: {
    type: Date,
    default: Date.now,
  },
  expires_at: {
    type: Date,
    required: true,
  },
  used_at: {
    type: Date,
    default: null,
  },
})

// Expired tokens delete themselves; lookups by user for invalidation
// stay indexed. token_hash already has a unique index.
passwordResetTokenSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 })
passwordResetTokenSchema.index({ user_id: 1, used_at: 1 })

module.exports = mongoose.model('PasswordResetToken', passwordResetTokenSchema)
