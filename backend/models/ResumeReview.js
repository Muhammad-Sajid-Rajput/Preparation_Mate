const mongoose = require('mongoose')

const resumeReviewSchema = new mongoose.Schema({
  userId:          { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  fileUrl:         { type: String, required: true },
  publicId:        { type: String, required: true },
  resourceType:     { type: String, enum: ['image','raw'], default: 'image' },
  deliveryType:     { type: String, enum: ['public','authenticated'], default: 'public' },
  targetRole:      { type: String, required: true },
  atsScore:        Number,
  keywordMatch:    Number,
  // Null when the model did not return a valid value; the UI shows
  // Unknown instead of inventing a passing grade.
  format:          { type: String, enum: ['Good', 'Needs work', null], default: null },
  length:          { type: String, enum: ['Optimal', 'Too long', 'Too short', null], default: null },
  strengths:       [String],
  weaknesses:      [String],
  missingKeywords: [{ keyword: String, priority: { type: String, enum: ['high','medium'] }, placement: { type: String, enum: ['skills','experience','summary','projects', null], default: null } }],
  // What the parser actually extracted, so the UI can show a parse
  // preview without storing resume text or contact values.
  parsedPreview: {
    pageCount: Number,
    extractedChars: Number,
    sectionsDetected: [String],
    hasEmail: Boolean,
    hasPhone: Boolean,
    hasLinkedIn: Boolean,
    hasGitHub: Boolean,
  },
  recommendations: [{ before: String, after: String }],
  // Hybrid score transparency: deterministic components computed in
  // code plus the AI judgement component, with the weights used.
  scoreBreakdown: {
    basis: { type: String, enum: ['job-description', 'target-role-only', null], default: null },
    weights: { keyword: Number, experience: Number, formatting: Number, aiJudgement: Number },
    keyword: { score: Number, matchedKeywords: [String], keywordsChecked: Number },
    experience: {
      score: Number, totalMonths: Number, rangesFound: Number, datedHistoryFound: Boolean,
      gaps: [{ from: String, to: String, months: Number }],
    },
    formatting: {
      score: Number, wordCount: Number, bulletCount: Number,
      checks: [{ label: String, passed: Boolean, points: Number }],
    },
    aiJudgement: { score: Number },
  },
  reviewVersion:   { type: Number, default: 1 },
}, { timestamps: true })

resumeReviewSchema.index({ userId: 1, createdAt: -1 })

module.exports = mongoose.model('ResumeReview', resumeReviewSchema)
