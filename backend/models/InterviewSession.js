const mongoose = require('mongoose')

const interviewSessionSchema = new mongoose.Schema({
  userId:          { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  role:            { type: String, required: true },
  experienceLevel: { type: String, enum: ['entry','mid','senior'], required: true },
  specialization:  String,
  qas: [{
    question:    String,
    modelAnswer: String,
    category:    { type: String, enum: ['Technical','Behavioral','Situational'] },
    difficulty:  String,
    reviewed:    { type: Boolean, default: false },
    // Set while an evaluation is in flight (atomic pre-AI claim in
    // interviewService); cleared on commit or AI failure. A claim
    // older than the stale window may be taken over after a crash.
    evaluatingAt: Date,
    userAnswer:  String,
    feedback:    String,
    score:       Number,
    rubric: {
      coverage: Number,
      clarity: Number,
      depth: Number,
    },
  }],
}, { timestamps: true })

interviewSessionSchema.index({ userId: 1, createdAt: -1 })

module.exports = mongoose.model('InterviewSession', interviewSessionSchema)
