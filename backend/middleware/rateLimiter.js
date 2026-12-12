const rateLimit = require('express-rate-limit')
const jwt = require('jsonwebtoken')

// Key by account when the route is authenticated (verifyToken ran first),
// so one user cannot dodge a limit by rotating IPs and users behind a
// shared NAT do not throttle each other. Unauthenticated routes fall back
// to the client IP, with IPv6 addresses collapsed to their /64 prefix so
// a single host cannot mint fresh keys from its own address block.
const ipKey = (req) => {
  const ip = String(req.ip || req.socket?.remoteAddress || 'unknown')
  if (!ip.includes(':')) return `ip:${ip}`
  const bare = ip.replace(/^::ffff:/i, '')
  if (!bare.includes(':')) return `ip:${bare}`
  return `ip:${bare.split(':').slice(0, 4).join(':')}::/64`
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
      const decoded = jwt.verify(header.split(' ')[1], process.env.JWT_ACCESS_SECRET)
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

// Strict limiter for auth endpoints: 5 attempts per 15 minutes per IP
const authLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: 'Too many attempts. Please try again in 15 minutes.',
})

// Rate limiter specifically for forgot password requests: 5 requests per hour per IP
const forgotPasswordLimiter = makeLimiter({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5,
  message: 'Too many password reset requests. Please try again in an hour.',
})

const otpLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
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

// Reset-token validation and consumption.
const resetTokenLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many password reset attempts. Please try again in 15 minutes.',
})

module.exports = {
  standard, readLimiter, writeLimiter, aiRoutes, chatLimiter, quizSubmitLimiter, uploadLimiter,
  refreshLimiter, logoutLimiter, authLimiter, forgotPasswordLimiter,
  otpLimiter, passwordChangeLimiter, resetTokenLimiter,
  // Exported for tests.
  makeLimiter, userOrIpKey, ipKey, verifiedUserOrIpKey,
}
