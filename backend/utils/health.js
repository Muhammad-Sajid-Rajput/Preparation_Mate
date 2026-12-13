// Deep health check for GET /api/health.
//
// The old endpoint reported only Mongoose readyState, so a deploy
// with dead SMTP credentials looked healthy until the first OTP
// silently failed. This checks the database with a real ping and
// the email transporter with a verify, both time-bounded so a hung
// dependency cannot hang the probe. The email result is cached by
// the verifier (see utils/emailSender), so platform probes every
// few seconds do not open an SMTP connection each time.
//
// Status semantics, deliberately asymmetric:
// - Database down: HTTP 503. The API cannot serve anything; the
//   platform should stop routing here / restart the instance.
// - Email down or unconfigured: HTTP 200 with status "degraded".
//   Restarting the instance cannot fix SMTP credentials, and a 503
//   would put a working API into a restart loop. The degraded flag
//   is for humans and monitors watching the body.

const withTimeout = (promise, timeoutMs, label) => {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs)
    if (timer.unref) timer.unref()
  })
  return Promise.race([Promise.resolve(promise), timeout])
    .finally(() => clearTimeout(timer))
}

const createHealthHandler = ({
  getDbState,
  pingDb,
  verifyEmail,
  version,
  uptimeSeconds = () => process.uptime(),
  now = () => new Date(),
  dbTimeoutMs = 2000,
  emailTimeoutMs = 3000,
}) => async (_req, res) => {
  const checks = {}

  // Database: readyState 1 is connected; still ping, because a
  // half-open socket can report connected while every query hangs.
  if (getDbState() !== 1) {
    checks.database = { status: 'disconnected' }
  } else {
    const started = Date.now()
    try {
      await withTimeout(pingDb(), dbTimeoutMs, 'Database ping')
      checks.database = { status: 'connected', latencyMs: Date.now() - started }
    } catch (err) {
      checks.database = { status: 'error', error: err.message }
    }
  }

  // Email: verifyEmail returns { status: 'ok' | 'error' |
  // 'not_configured', checkedAt, cached } and caches internally;
  // the timeout here is a second belt in case it ever hangs.
  try {
    const email = await withTimeout(verifyEmail(), emailTimeoutMs, 'Email verify')
    checks.email = {
      status: email.status,
      ...(email.checkedAt ? { checkedAt: email.checkedAt } : {}),
      ...(email.cached ? { cached: true } : {}),
    }
  } catch (err) {
    checks.email = { status: 'error', error: err.message }
  }

  const dbOk = checks.database.status === 'connected'
  const emailOk = checks.email.status === 'ok'
  const status = !dbOk ? 'unhealthy' : emailOk ? 'ok' : 'degraded'

  res.status(dbOk ? 200 : 503).json({
    status,
    // Back-compat fields for anything already reading the old shape.
    db: dbOk ? 'connected' : 'disconnected',
    checks,
    version: version || 'unknown',
    uptimeSeconds: Math.floor(uptimeSeconds()),
    timestamp: now().toISOString(),
  })
}

module.exports = { createHealthHandler, withTimeout }
