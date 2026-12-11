const User = require('../models/User')

// Only users whose counters still belong to a previous UTC day (or were
// never initialised) are reset. Users who already reserved quota today
// are never matched, so a late or repeated midnight run cannot wipe fresh
// reservations and hand out a second allowance. quotaGuard also resets
// lazily on the first action of a new day; this job just keeps stored
// counters (and the admin view) fresh for inactive users.
const staleQuotaFilter = (now = new Date()) => {
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  return {
    $or: [
      { 'usageStats.date': { $lt: todayStart } },
      { 'usageStats.date': { $exists: false } },
      { 'usageStats.date': null },
    ],
  }
}

async function resetQuotas() {
  try {
    const result = await User.updateMany(staleQuotaFilter(), {
      $set: {
        'usageStats.date':        new Date(),
        'usageStats.chatCount':   0,
        'usageStats.quizCount':   0,
        'usageStats.resumeCount': 0,
        'usageStats.pdfCount':    0,
        'usageStats.interviewCount': 0,
        'usageStats.plannerCount':   0,
      }
    })
    console.log(`[CRON] Daily quotas reset for ${result?.modifiedCount ?? 0} stale users`)
  } catch (err) {
    console.error('[CRON] Quota reset failed:', err.message)
  }
}

resetQuotas.staleQuotaFilter = staleQuotaFilter
module.exports = resetQuotas
