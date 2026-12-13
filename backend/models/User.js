const mongoose = require('mongoose')

const userSchema = new mongoose.Schema({
  name:             { type: String, required: true, maxlength: 100 },
  email:            { type: String, required: true, unique: true, lowercase: true },
  passwordHash:     { type: String, required: true },
  isVerified:       { type: Boolean, default: false },
  otpHash:              String,
  otpExpiresAt:         Date,
  otpAttempts:          { type: Number, default: 0 },
  goalPreference:   { type: String, enum: ['exam', 'interview', 'both', 'learning'], default: 'exam' },
  studyStreak:      { type: Number, default: 0 },
  lastActiveDate:   Date,
  // UTC dates (YYYY-MM-DD) with real study activity, newest last, capped.
  activityDays:     { type: [String], default: [] },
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
  prevRefreshTokenHash: String,
  // When prevRefreshTokenHash was rotated out; bounds the parallel-tab
  // refresh grace window (utils/credentials).
  prevRefreshTokenRotatedAt: Date,
  tokenVersion: { type: Number, default: 0 },
}, { timestamps: true })

userSchema.methods.recordActivity = function() {
  const now = new Date()
  // Quota days are UTC days, matching quotaGuard.
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  // Quota counters are owned by quotaGuard; never reset them here.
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
  const todayStr = today.toISOString().split('T')[0]
  const days = Array.isArray(this.activityDays) ? [...this.activityDays] : []
  if (!days.includes(todayStr)) days.push(todayStr)
  this.activityDays = days.sort().slice(-60)
}

// Targeted streak update: $set only streak fields so a stale document can
// never overwrite quota counters reserved atomically by quotaGuard.
userSchema.statics.recordActivityFor = async function (userId) {
  const user = await this.findById(userId).select('studyStreak lastActiveDate activityDays')
  if (!user) return null
  user.recordActivity()
  return this.findByIdAndUpdate(userId,
    { $set: { studyStreak: user.studyStreak, lastActiveDate: user.lastActiveDate, activityDays: user.activityDays } },
    { returnDocument: 'after' })
}

userSchema.index({ 'usageStats.date': 1 })
userSchema.index({ lastActiveDate: -1 })
userSchema.index({ createdAt: -1 })

module.exports = mongoose.model('User', userSchema)
