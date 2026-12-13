const { logger } = require('../utils/logger')
const User = require('../models/User')

module.exports = async function checkStreaks() {
  try {
    const yesterday = new Date()
    yesterday.setDate(yesterday.getDate() - 1)
    yesterday.setHours(0, 0, 0, 0)

    // Reset streak for users who missed yesterday
    await User.updateMany(
      { lastActiveDate: { $lt: yesterday }, studyStreak: { $gt: 0 } },
      { $set: { studyStreak: 0 } }
    )
    logger.info('check_streaks_log', { message: '[CRON] Streak check complete' })
  } catch (err) {
    logger.error('check_streaks_log', { message: '[CRON] Streak check failed:', error: err.message })
  }
}
