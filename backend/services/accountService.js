const { logger } = require('../utils/logger')
const Note = require('../models/Note')
const NoteChunk = require('../models/NoteChunk')
const ChatSession = require('../models/ChatSession')
const Quiz = require('../models/Quiz')
const QuizResult = require('../models/QuizResult')
const StudyPlan = require('../models/StudyPlan')
const Task = require('../models/Task')
const InterviewSession = require('../models/InterviewSession')
const ResumeReview = require('../models/ResumeReview')
const TopicMastery = require('../models/TopicMastery')
const ApiUsageLog = require('../models/ApiUsageLog')
const PasswordResetToken = require('../models/PasswordResetToken')
const User = require('../models/User')
const fileUploader = require('./storage/cloudinaryService')
const { mapWithConcurrency } = require('../utils/concurrency')
const { invalidateReadyNoteCache } = require('./rag/retrievalService')

// Delete every record and stored file belonging to a user, then the
// user. Database rows go first, stored files last: the old order
// deleted Cloudinary files while the account was still fully alive,
// so a failure mid-way left live notes pointing at missing files.
// File deletion is best-effort after the account is gone; a storage
// failure is logged and leaves an orphan file, never a half-deleted
// account. Both fan-outs are bounded instead of firing every delete
// at once.
const DB_DELETE_CONCURRENCY = 4
const FILE_DELETE_CONCURRENCY = 5

exports.deleteAccountCascade = async (userId) => {
  const [notes, resumes] = await Promise.all([
    Note.find({ userId }).select('publicId resourceType deliveryType').lean(),
    ResumeReview.find({ userId }).select('publicId resourceType deliveryType').lean(),
  ])
  const files = [...notes, ...resumes].filter((f) => f.publicId)

  const childDeletes = [
    () => NoteChunk.deleteMany({ userId }),
    () => Note.deleteMany({ userId }),
    () => ChatSession.deleteMany({ userId }),
    () => QuizResult.deleteMany({ userId }),
    () => Quiz.deleteMany({ userId }),
    () => Task.deleteMany({ userId }),
    () => StudyPlan.deleteMany({ userId }),
    () => InterviewSession.deleteMany({ userId }),
    () => ResumeReview.deleteMany({ userId }),
    () => TopicMastery.deleteMany({ userId }),
    // Usage rows survive anonymized: deleting the account must not
    // erase today's recorded spend from the daily ceiling total.
    // Only aggregate accounting fields remain (provider, model,
    // feature, tokens, date); the user link is removed.
    () => ApiUsageLog.updateMany({ userId }, { $set: { userId: null } }),
    () => PasswordResetToken.deleteMany({ user_id: userId }),
  ]
  await mapWithConcurrency(childDeletes, DB_DELETE_CONCURRENCY, (run) => run())
  invalidateReadyNoteCache(userId)

  await User.findByIdAndDelete(userId)

  // Second sweep for rows an in-flight request may have recreated
  // between the first pass and the user row disappearing (a chat
  // persist, a planner insert, note chunks landing late). With the
  // user gone, auth rejects new work, so this pass is the last one
  // needed; failures are logged, not fatal to the deletion.
  const sweep = [
    () => NoteChunk.deleteMany({ userId }),
    () => Task.deleteMany({ userId }),
    () => ChatSession.deleteMany({ userId }),
    () => Note.deleteMany({ userId }),
    () => StudyPlan.deleteMany({ userId }),
  ]
  const sweepResults = await Promise.allSettled(
    sweep.map((run) => run())
  )
  for (const result of sweepResults) {
    if (result.status === 'rejected') {
      logger.error('account_service_log', { message: `[accountService] post-delete sweep failed for user ${userId}:`, error: result.reason?.message || result.reason })
    }
  }

  const results = await mapWithConcurrency(files, FILE_DELETE_CONCURRENCY, async (f) => {
    try {
      await fileUploader.deleteFile(f.publicId, f.resourceType, f.deliveryType)
      return true
    } catch {
      return false
    }
  })
  const failed = results.filter((ok) => !ok).length
  if (failed) logger.error('account_service_log', { message: `[accountService] ${failed} stored file(s) could not be deleted for user ${userId}` })

  return { filesDeleted: files.length - failed, filesFailed: failed }
}

exports._test = { DB_DELETE_CONCURRENCY, FILE_DELETE_CONCURRENCY }
