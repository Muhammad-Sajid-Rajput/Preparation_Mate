require('dotenv').config()
const { validateEnv, normalizeClientUrl } = require('./config/env')
const { logger } = require('./utils/logger')
const { installProcessHandlers } = require('./utils/processHandlers')
try {
  validateEnv()
  for (const warning of validateEnv.warnings || []) {
    logger.warn('env_warning', { message: warning })
  }
  // Normalize once at startup so every consumer (CORS, cookie
  // origin check, email links) sees the bare origin even when the
  // dashboard value was pasted with a trailing slash.
  process.env.CLIENT_URL = normalizeClientUrl(process.env.CLIENT_URL)
} catch (err) {
  logger.error('env_validation_failed', { error: err })
  process.exit(1)
}
const mongoose = require('mongoose')
const app = require('./app')
const connectDB = require('./config/db')
const cron = require('node-cron')
const resetQuotas = require('./jobs/resetQuotas')
const checkStreaks = require('./jobs/checkStreaks')
const { sweepStalePendingNotes } = require('./services/noteService')
const { version } = require('./package.json')

const PORT = process.env.PORT || 5000

let server = null
let jobs = []
let noteSweeper = null
let shuttingDown = false

const shutdown = (signal, exitCode = 0) => {
  if (shuttingDown) return
  shuttingDown = true
  logger.info('shutdown_started', { signal, exitCode })
  jobs.forEach(job => job.stop())
  if (noteSweeper) clearInterval(noteSweeper)
  const finish = async () => {
    await mongoose.connection.close().catch(() => {})
    process.exit(exitCode)
  }
  if (server) server.close(finish)
  else finish()
  // A hung connection must not block the platform restart forever.
  setTimeout(() => process.exit(exitCode || 1), 10000).unref()
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
// Unhandled rejection / uncaught exception: log structured, then
// shut down non-zero so the platform restarts a clean instance
// instead of serving from unknown state.
installProcessHandlers({ onFatal: (kind) => shutdown(kind, 1) })

connectDB().then(() => {
  server = app.listen(PORT, () => {
    logger.info('server_started', { port: Number(PORT), version, env: process.env.NODE_ENV || 'development' })
  })

  // In-process cron assumes exactly ONE always-on backend instance.
  // Scaling to two instances runs every job twice (quota reset and
  // streak check are idempotent-ish but wasteful and racy), and a
  // sleeping free-tier instance misses the 23:00 UTC streak job.
  // Keep the deployment at one instance; see README/render.yaml.
  // Quota day boundary is UTC everywhere in this app, so pin cron
  // to UTC instead of depending on the host timezone.
  jobs = [
    cron.schedule('0 0 * * *', resetQuotas, { timezone: 'UTC' }),
    cron.schedule('0 23 * * *', checkStreaks, { timezone: 'UTC' }),
  ]

  // Notes left pending by a previous process (restart mid-processing)
  // are marked failed on startup and every 10 minutes after, instead of
  // staying pending forever.
  const runNoteSweeper = () => sweepStalePendingNotes()
    .catch(err => logger.error('note_sweeper_failed', { error: err }))
  runNoteSweeper()
  noteSweeper = setInterval(runNoteSweeper, 10 * 60 * 1000)
  noteSweeper.unref()
}).catch((err) => {
  logger.error('startup_failed', { error: err })
  process.exit(1)
})
