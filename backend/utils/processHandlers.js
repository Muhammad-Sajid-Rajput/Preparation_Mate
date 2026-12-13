const { logger } = require('./logger')

// Last-resort process handlers. Without them an unhandled rejection
// either crashes with a bare stack (Node default) or, worse, is
// swallowed by a stray .catch somewhere and the process keeps
// serving from unknown state. Both events are logged structured,
// then handed to onFatal, which shuts down gracefully and exits
// non-zero so the platform restarts a clean instance. Continuing
// after an uncaught exception is not safe: in-flight state may be
// half-written.
const installProcessHandlers = ({ proc = process, onFatal, log = logger } = {}) => {
  const fatal = typeof onFatal === 'function'
    ? onFatal
    : () => proc.exit(1)

  proc.on('unhandledRejection', (reason) => {
    log.error('unhandled_rejection', {
      error: reason instanceof Error ? reason : new Error(String(reason)),
    })
    fatal('unhandledRejection')
  })
  proc.on('uncaughtException', (err) => {
    log.error('uncaught_exception', { error: err })
    fatal('uncaughtException')
  })
}

module.exports = { installProcessHandlers }
