const mongoose = require('mongoose')

const userSchema = new mongoose.Schema({
  name:             { type: String, required: true, maxlength: 100 },
  email:            { type: String, required: true, unique: true, lowercase: true },
  passwordHash:     { type: String, required: true },
  role:             { type: String, enum: ['user', 'admin'], default: 'user' },
  isVerified:       { type: Boolean, default: false },
  otpHash:              String,
  otpExpiresAt:         Date,
  otpAttempts:          { type: Number, default: 0 },
  goalPreference:   { type: String, enum: ['exam', 'interview', 'both'], default: 'exam' },
  studyStreak:      { type: Number, default: 0 },
  lastActiveDate:   Date,
  usageStats: {
    date:         Date,
    chatCount:    { type: Number, default: 0 },
    quizCount:    { type: Number, default: 0 },
    resumeCount:  { type: Number, default: 0 },
    pdfCount:     { type: Number, default: 0 },
    interviewCount: { type: Number, default: 0 },
    plannerCount:   { type: Number, default: 0 },
  },
  refreshTokenHash: String,
}, { timestamps: true })

userSchema.methods.recordActivity = function() {
  const now = new Date()
  // Quota days are UTC days, matching quotaGuard.
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const statsDate = this.usageStats?.date ? new Date(this.usageStats.date) : null
  const isToday = statsDate &&
    statsDate.getUTCFullYear() === today.getUTCFullYear() &&
    statsDate.getUTCMonth() === today.getUTCMonth() &&
    statsDate.getUTCDate() === today.getUTCDate()

  if (!isToday) {
    this.usageStats = {
      date: now,
      chatCount: 0,
      quizCount: 0,
      resumeCount: 0,
      pdfCount: 0,
      interviewCount: 0,
      plannerCount: 0,
    }
  }

  // Update study streak
  if (!this.lastActiveDate || !this.studyStreak) {
    this.studyStreak = 1
  } else {
    const lastActive = new Date(this.lastActiveDate)
    const lastActiveDay = new Date(Date.UTC(lastActive.getUTCFullYear(), lastActive.getUTCMonth(), lastActive.getUTCDate()))
    const diffTime = today.getTime() - lastActiveDay.getTime()
    const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24))

    if (diffDays === 1) {
      this.studyStreak += 1
    } else if (diffDays > 1) {
      this.studyStreak = 1
    }
  }

  this.lastActiveDate = now
}

userSchema.index({ 'usageStats.date': 1 })

module.exports = mongoose.model('User', userSchema)
