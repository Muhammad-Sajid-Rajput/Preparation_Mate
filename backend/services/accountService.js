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

// Delete every record and stored file belonging to a user, then the user.
// Cloudinary deletions are best-effort: a storage failure is logged but does
// not leave the account half-deleted in the database.
exports.deleteAccountCascade = async (userId) => {
  const [notes, resumes] = await Promise.all([
    Note.find({ userId }).select('publicId resourceType deliveryType'),
    ResumeReview.find({ userId }).select('publicId resourceType deliveryType'),
  ])
  const files = [...notes, ...resumes].filter((f) => f.publicId)
  const results = await Promise.allSettled(
    files.map((f) => fileUploader.deleteFile(f.publicId, f.resourceType, f.deliveryType))
  )
  const failed = results.filter((r) => r.status === 'rejected').length
  if (failed) console.error(`[accountService] ${failed} stored file(s) could not be deleted for user ${userId}`)

  await Promise.all([
    NoteChunk.deleteMany({ userId }),
    Note.deleteMany({ userId }),
    ChatSession.deleteMany({ userId }),
    QuizResult.deleteMany({ userId }),
    Quiz.deleteMany({ userId }),
    Task.deleteMany({ userId }),
    StudyPlan.deleteMany({ userId }),
    InterviewSession.deleteMany({ userId }),
    ResumeReview.deleteMany({ userId }),
    TopicMastery.deleteMany({ userId }),
    // Usage rows survive anonymized: deleting the account must not
    // erase today's recorded spend from the daily ceiling total.
    // Only aggregate accounting fields remain (provider, model,
    // feature, tokens, date); the user link is removed.
    ApiUsageLog.updateMany({ userId }, { $set: { userId: null } }),
    PasswordResetToken.deleteMany({ user_id: userId }),
  ])
  await User.findByIdAndDelete(userId)
  return { filesDeleted: files.length - failed, filesFailed: failed }
}
