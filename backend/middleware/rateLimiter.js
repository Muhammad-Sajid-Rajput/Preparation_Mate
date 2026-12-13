const rateLimit = require('express-rate-limit')
const crypto = require('crypto')
const { verifyAccessToken } = require('../utils/credentials')

// Key by account when the route is authenticated (verifyToken ran first),
// so one user cannot dodge a limit by rotating IPs and users behind a
// shared NAT do not throttle each other. Unauthenticated routes fall back
// to the client IP, with IPv6 addresses collapsed to their /64 prefix so
// a single host cannot mint fresh keys from its own address block.
const ipKey = (req) => {
  const ip = String(req.ip || req.socket?.remoteAddress || 'unknown')
  if (!ip.includes(':')) return `ip:${ip}`
  // Strip zone id, then unwrap IPv4-mapped forms (::ffff:1.2.3.4).
  let bare = ip.split('%')[0].toLowerCase()
  const mapped = bare.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
  if (mapped) return `ip:${mapped[1]}`
  // Expand :: compression first: taking the first four colon groups of
  // a compressed address (2001:db8::1 vs 2001:db8:0:0:...:1) used to
  // mint different keys for hosts inside the same /64.
  const [head, tail] = bare.split('::')
  let groups
  if (tail === undefined) {
    groups = bare.split(':')
  } else {
    const headGroups = head ? head.split(':') : []
    const tailGroups = tail ? tail.split(':') : []
    const missing = Math.max(0, 8 - headGroups.length - tailGroups.length)
    groups = [...headGroups, ...Array(missing).fill('0'), ...tailGroups]
  }
  const prefix = groups.slice(0, 4)
    .map((g) => parseInt(g || '0', 16).toString(16))
    .join(':')
  return `ip:${prefix}::/64`
}
const userOrIpKey = (req) => (req.user?._id ? `user:${req.user._id}` : ipKey(req))

const makeLimiter = ({ windowMs, max, message, keyByUser = false, skip, keyGenerator, skipNotModified = false }) => rateLimit({
  windowMs,
  max,
  standardHeaders: true,
  legacyHeaders: false,
  // 304s cost almost nothing (ETag hit, no body); do not count them
  // against the read budget or normal revalidation throttles itself.
  ...(skipNotModified ? {
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode === 304,
  } : {}),
  handler: (req, res) => {
    const reset = req.rateLimit?.resetTime
    const retryAfter = reset ? Math.max(1, Math.ceil((new Date(reset) - Date.now()) / 1000)) : Math.ceil(windowMs / 1000)
    res.set('Retry-After', String(retryAfter))
    res.status(429).json({ success: false, error: message, retryAfterSeconds: retryAfter })
  },
  ...(keyGenerator ? { keyGenerator } : keyByUser ? { keyGenerator: userOrIpKey } : {}),
  ...(skip ? { skip } : {}),
})

// Global limiters mount before route auth, so req.user is not set yet.
// Verify the access token signature (no DB hit) purely to bucket by
// account: shared-NAT users stop throttling each other, and one account
// cannot dodge by rotating IPs. Invalid/absent token falls back to IP.
const verifiedUserOrIpKey = (req) => {
  if (req.user?._id) return `user:${req.user._id}`
  const header = req.headers?.authorization
  if (header?.startsWith('Bearer ') && process.env.JWT_ACCESS_SECRET) {
    try {
      const decoded = verifyAccessToken(header.split(' ')[1])
      if (decoded?._id) return `user:${decoded._id}`
    } catch { /* fall through to IP */ }
  }
  return ipKey(req)
}

// Global ceiling for every /api route (mounted in app.js). Generous
// enough for dashboard bursts and shared IPs; it exists to cap scraping
// and runaway clients, not normal use. Health checks are exempt so a
// platform probe can never throttle itself into a restart loop.
// Reads and writes get separate budgets. One dashboard load is ~8 GETs
// and normal navigation/HMR bursts far exceed a write-safe ceiling, so
// reads are generous (600/min/account) while writes keep 300/min.
// Auth/OTP/AI/upload routes keep their own strict limiters below.
const readLimiter = makeLimiter({
  windowMs: 60 * 1000,
  max: 600,
  message: 'Too many requests. Please slow down and try again shortly.',
  keyGenerator: verifiedUserOrIpKey,
  skipNotModified: true,
  skip: (req) => req.path === '/health' || !['GET', 'HEAD'].includes(req.method),
})
const writeLimiter = makeLimiter({
  windowMs: 60 * 1000,
  max: 300,
  message: 'Too many requests. Please slow down and try again shortly.',
  keyGenerator: verifiedUserOrIpKey,
  skip: (req) => ['GET', 'HEAD'].includes(req.method),
})
const standard = [readLimiter, writeLimiter]

// AI-generating routes (planner, quiz generate, interview). Daily quota
// is the real budget guard; this caps burst rate per account.
const aiRoutes = makeLimiter({
  windowMs: 60 * 1000,
  max: 10,
  message: 'AI rate limit exceeded. Try again shortly.',
  keyByUser: true,
})

// Chat is conversational, so allow a faster burst than other AI routes;
// the 50/day chat quota still bounds total spend.
const chatLimiter = makeLimiter({
  windowMs: 60 * 1000,
  max: 30,
  message: 'Too many messages. Please wait a moment and try again.',
  keyByUser: true,
})

// Quiz submission writes results and mastery; no AI, but cap replay spam.
const quizSubmitLimiter = makeLimiter({
  windowMs: 60 * 1000,
  max: 30,
  message: 'Too many submissions. Please wait a moment and try again.',
  keyByUser: true,
})

// Uploads buffer whole files in memory and trigger PDF parsing, so they
// get their own per-account ceiling ahead of multer and quota.
const uploadLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many uploads. Please try again in 15 minutes.',
  keyByUser: true,
})

// Refresh rotates a session on every call; logout hits the database.
// Both were unlimited. Normal clients refresh at most every access-token
// lifetime (15 minutes) per tab, so these ceilings never bite real use.
const refreshLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: 'Too many session requests. Please try again in 15 minutes.',
})

const logoutLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many requests. Please try again in 15 minutes.',
})

// Auth endpoints get two independent limiters each, with separate
// buckets per endpoint: a per-IP ceiling (loose enough that users
// behind a shared NAT do not lock each other out) and a per-account
// ceiling keyed by the submitted email (so rotating IPs does not dodge
// the cap, and one victim cannot be email-bombed from many addresses).
// The account key is a hash of the normalized submitted email, applied
// before any account lookup, so hitting it reveals nothing about
// whether the account exists. Register, login, resend, and forgot each
// have their own pair: exhausting one does not consume another.
const emailAccountKey = (req) => {
  const email = typeof req.body?.email === 'string'
    ? req.body.email.trim().toLowerCase()
    : ''
  if (!email || email.length > 254 || !email.includes('@')) return null
  const digest = crypto.createHash('sha256').update(email).digest('hex').slice(0, 32)
  return `acct:${digest}`
}

const authLimitPair = ({ windowMs, ipMax, accountMax, message }) => [
  makeLimiter({ windowMs, max: ipMax, message }),
  makeLimiter({
    windowMs,
    max: accountMax,
    message,
    keyGenerator: emailAccountKey,
    // No usable email in the body: the per-IP limiter and the route's
    // own validation handle it; do not bucket all such requests together.
    skip: (req) => emailAccountKey(req) === null,
  }),
]

const registerLimiters = authLimitPair({
  windowMs: 15 * 60 * 1000, ipMax: 20, accountMax: 5,
  message: 'Too many attempts. Please try again in 15 minutes.',
})
const loginLimiters = authLimitPair({
  windowMs: 15 * 60 * 1000, ipMax: 30, accountMax: 10,
  message: 'Too many attempts. Please try again in 15 minutes.',
})
const resendOtpLimiters = authLimitPair({
  windowMs: 15 * 60 * 1000, ipMax: 20, accountMax: 3,
  message: 'Too many code requests. Please try again in 15 minutes.',
})
const forgotPasswordLimiters = authLimitPair({
  windowMs: 60 * 60 * 1000, ipMax: 10, accountMax: 3,
  message: 'Too many password reset requests. Please try again in an hour.',
})
// OTP verification and the generic check-email probe: per-IP plus
// per-account, separate from the resend bucket.
const otpLimiters = authLimitPair({
  windowMs: 15 * 60 * 1000, ipMax: 30, accountMax: 10,
  message: 'Too many verification attempts. Please try again in 15 minutes.',
})

// Password change requires the current password; limit guessing with a
// stolen access token. Keyed per account when authenticated.
const passwordChangeLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: 'Too many password change attempts. Please try again in 15 minutes.',
  keyByUser: true,
})

// Account deletion requires the account password; limit guessing with
// a stolen access token the same way password change is limited.
const accountDeleteLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: 'Too many account deletion attempts. Please try again in 15 minutes.',
  keyByUser: true,
})

// Reset-token validation and consumption.
const resetTokenLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many password reset attempts. Please try again in 15 minutes.',
})

module.exports = {
  standard, readLimiter, writeLimiter, aiRoutes, chatLimiter, quizSubmitLimiter, uploadLimiter,
  refreshLimiter, logoutLimiter,
  registerLimiters, loginLimiters, resendOtpLimiters,
  forgotPasswordLimiters, otpLimiters,
  passwordChangeLimiter, accountDeleteLimiter, resetTokenLimiter,
  // Exported for tests.
  makeLimiter, userOrIpKey, ipKey, verifiedUserOrIpKey, emailAccountKey,
}
