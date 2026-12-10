const User = require('../models/User')

const LIMITS = () => ({
  quiz:      parseInt(process.env.DAILY_QUIZ_LIMIT)      || 20,
  chat:      parseInt(process.env.DAILY_CHAT_LIMIT)      || 50,
  resume:    parseInt(process.env.DAILY_RESUME_LIMIT)    || 2,
  pdf:       parseInt(process.env.DAILY_PDF_LIMIT)       || 10,
  interview: parseInt(process.env.DAILY_INTERVIEW_LIMIT) || 20,
  planner:   parseInt(process.env.DAILY_PLANNER_LIMIT)   || 10,
})

const COUNT_FIELDS = ['chatCount', 'quizCount', 'resumeCount', 'pdfCount', 'interviewCount', 'plannerCount']

// Reserves one unit of today's (UTC) quota atomically before the AI call,
// so parallel requests cannot slip past the limit and generation itself counts.
const quotaGuard = (type) => async (req, res, next) => {
  try {
    const limit = LIMITS()[type]
    const field = `usageStats.${type}Count`
    const now = new Date()
    const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
    const tomorrowStart = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000)

    let reserved = await User.findOneAndUpdate(
      {
        _id: req.user._id,
        'usageStats.date': { $gte: todayStart, $lt: tomorrowStart },
        [field]: { $lt: limit },
      },
      { $inc: { [field]: 1 } },
      { new: true }
    )

    if (!reserved) {
      // First counted action of a new UTC day: reset counters, count this one.
      const reset = { 'usageStats.date': now }
      for (const f of COUNT_FIELDS) reset[`usageStats.${f}`] = f === `${type}Count` ? 1 : 0
      reserved = await User.findOneAndUpdate(
        {
          _id: req.user._id,
          $or: [
            { 'usageStats.date': { $lt: todayStart } },
            { 'usageStats.date': { $exists: false } },
            { 'usageStats.date': null },
          ],
        },
        { $set: reset },
        { new: true }
      )
    }

    if (!reserved) {
      return res.status(429).json({
        success: false,
        error: `Daily ${type} limit reached (${limit}). Resets at midnight UTC.`,
      })
    }
    req.user.usageStats = reserved.usageStats
    next()
  } catch (err) { next(err) }
}

quotaGuard.LIMITS = LIMITS
module.exports = quotaGuard
