const { logger } = require('../utils/logger')
const User = require('../models/User')

const limitFromEnv = (value, fallback) => {
  const parsed = parseInt(value, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

const LIMITS = () => ({
  quiz:      limitFromEnv(process.env.DAILY_QUIZ_LIMIT, 20),
  chat:      limitFromEnv(process.env.DAILY_CHAT_LIMIT, 50),
  resume:    limitFromEnv(process.env.DAILY_RESUME_LIMIT, 2),
  pdf:       limitFromEnv(process.env.DAILY_PDF_LIMIT, 10),
  interview: limitFromEnv(process.env.DAILY_INTERVIEW_LIMIT, 20),
  planner:   limitFromEnv(process.env.DAILY_PLANNER_LIMIT, 10),
})

const COUNT_FIELDS = ['chatCount', 'quizCount', 'resumeCount', 'pdfCount', 'interviewCount', 'plannerCount']
const DAY_MS = 24 * 60 * 60 * 1000

const utcDayStart = (date) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))

// Reserves one unit of today's (UTC) quota atomically before the AI call,
// so parallel requests cannot slip past the limit and generation itself counts.
//
// Day rollover: the first counted action of a new day resets the counters
// with a conditional update that only matches a stale/missing date. When
// several first-of-day requests race, exactly one wins that reset; the
// losers must retry the plain increment against the now-current day instead
// of failing with a spurious 429. The loop below does that (recomputing the
// day each pass, so a request straddling midnight also lands on the new
// day), and only reports 429 once an increment against the current day
// still cannot fit under the limit.
const quotaGuard = (type) => async (req, res, next) => {
  try {
    const limit = LIMITS()[type]
    const field = `usageStats.${type}Count`

    let reserved = null
    let reservedDayStart = null
    for (let attempt = 0; attempt < 3 && !reserved; attempt++) {
      const now = new Date()
      const todayStart = utcDayStart(now)
      const tomorrowStart = new Date(todayStart.getTime() + DAY_MS)

      // Same-day increment, only while under the limit.
      reserved = await User.findOneAndUpdate(
        {
          _id: req.user._id,
          'usageStats.date': { $gte: todayStart, $lt: tomorrowStart },
          [field]: { $lt: limit },
        },
        { $inc: { [field]: 1 } },
        { returnDocument: 'after' }
      )
      if (reserved) { reservedDayStart = todayStart; break }

      // First counted action of a new UTC day: reset counters, count this
      // one. The stale-date condition makes this atomic against parallel
      // first-of-day requests and against the midnight cron: whoever
      // resets first wins, everyone else retries the increment above.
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
        { returnDocument: 'after' }
      )
      if (reserved) reservedDayStart = todayStart
    }

    if (!reserved) {
      return res.status(429).json({
        success: false,
        error: `Daily ${type} limit reached (${limit}). Resets at midnight UTC.`,
      })
    }
    req.user.usageStats = reserved.usageStats
    // Remember the reservation so an early failure (bad input, missing or
    // unowned record, unparseable file: anything rejected before the AI
    // call) can refund exactly this unit via quotaGuard.refundIfEarly.
    req.quotaReservation = { type, dayStart: reservedDayStart, refunded: false }
    next()
  } catch (err) { next(err) }
}

// Refund the unit reserved for this request, at most once. The decrement
// only applies while the counters still belong to the reserved UTC day and
// the count is positive, so a refund landing after midnight can never eat
// into the new day's allowance. Failures are swallowed (logged) so a refund
// problem never masks the original error.
quotaGuard.refund = async (req) => {
  const reservation = req?.quotaReservation
  if (!reservation || reservation.refunded || !req.user?._id) return false
  reservation.refunded = true
  const field = `usageStats.${reservation.type}Count`
  try {
    const updated = await User.findOneAndUpdate(
      {
        _id: req.user._id,
        'usageStats.date': {
          $gte: reservation.dayStart,
          $lt: new Date(reservation.dayStart.getTime() + DAY_MS),
        },
        [field]: { $gt: 0 },
      },
      { $inc: { [field]: -1 } },
      { returnDocument: 'after' }
    )
    if (updated) req.user.usageStats = updated.usageStats
    return Boolean(updated)
  } catch (err) {
    logger.error('quota_guard_log', { message: '[quota] refund failed:', error: err.message })
    return false
  }
}

// Refund only when the failure happened before any AI work was consumed.
// Services mark those errors with `refundQuota: true` (existence/ownership,
// state and input-validity checks, file parsing). AI failures (502) and
// anything after the AI call keep the unit spent, so retries cannot hammer
// the AI providers for free.
quotaGuard.refundIfEarly = async (req, err) => {
  if (!err?.refundQuota) return false
  return quotaGuard.refund(req)
}

quotaGuard.LIMITS = LIMITS
module.exports = quotaGuard
