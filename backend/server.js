require('dotenv').config()
const { validateEnv } = require('./config/env')
try {
  validateEnv()
  for (const warning of validateEnv.warnings || []) console.warn(`[env] ${warning}`)
} catch (err) {
  console.error(err.message)
  process.exit(1)
}
const mongoose = require('mongoose')
const app = require('./app')
const connectDB = require('./config/db')
const cron = require('node-cron')
const resetQuotas = require('./jobs/resetQuotas')
const checkStreaks = require('./jobs/checkStreaks')
const { sweepStalePendingNotes } = require('./services/noteService')

const PORT = process.env.PORT || 5000

connectDB().then(() => {
  const server = app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`)
  })

  // Quota day boundary is UTC everywhere in this app, so pin cron to UTC
  // instead of depending on the host timezone.
  const jobs = [
    cron.schedule('0 0 * * *', resetQuotas, { timezone: 'UTC' }),
    cron.schedule('0 23 * * *', checkStreaks, { timezone: 'UTC' }),
  ]

  // Notes left pending by a previous process (restart mid-processing)
  // are marked failed on startup and every 10 minutes after, instead of
  // staying pending forever.
  const runNoteSweeper = () => sweepStalePendingNotes()
    .catch(err => console.error('[notes] Sweeper failed:', err.message))
  runNoteSweeper()
  const noteSweeper = setInterval(runNoteSweeper, 10 * 60 * 1000)
  noteSweeper.unref()

  let shuttingDown = false
  const shutdown = (signal) => {
    if (shuttingDown) return
    shuttingDown = true
    console.log(`${signal} received, shutting down`)
    jobs.forEach(job => job.stop())
    clearInterval(noteSweeper)
    server.close(async () => {
      await mongoose.connection.close().catch(() => {})
      process.exit(0)
    })
    setTimeout(() => process.exit(1), 10000).unref()
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGINT', () => shutdown('SIGINT'))
})
