const rateLimit = require('express-rate-limit')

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

const makeLimiter = ({ windowMs, max, message, keyByUser = false, skip }) => rateLimit({
  windowMs,
  max,
  message: { success: false, error: message },
  standardHeaders: true,
  legacyHeaders: false,
  ...(keyByUser ? { keyGenerator: userOrIpKey } : {}),
  ...(skip ? { skip } : {}),
})

// Global ceiling for every /api route (mounted in app.js). Generous
// enough for dashboard bursts and shared IPs; it exists to cap scraping
// and runaway clients, not normal use. Health checks are exempt so a
// platform probe can never throttle itself into a restart loop.
const standard = makeLimiter({
  windowMs: 60 * 1000,
  max: 300,
  message: 'Too many requests. Please slow down and try again shortly.',
  skip: (req) => req.path === '/health',
})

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
  standard, aiRoutes, chatLimiter, quizSubmitLimiter, uploadLimiter,
  refreshLimiter, logoutLimiter, authLimiter, forgotPasswordLimiter,
  otpLimiter, passwordChangeLimiter, resetTokenLimiter,
  // Exported for tests.
  makeLimiter, userOrIpKey, ipKey,
}
