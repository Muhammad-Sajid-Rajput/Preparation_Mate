const rateLimit = require('express-rate-limit')

const standard = rateLimit({
  windowMs: 60 * 1000,
  max:      60,
  message:  { success: false, error: 'Too many requests' },
})

const aiRoutes = rateLimit({
  windowMs: 60 * 1000,
  max:      10,
  message:  { success: false, error: 'AI rate limit exceeded. Try again shortly.' },
})

// Strict limiter for auth endpoints: 5 attempts per 15 minutes per IP
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max:      5,
  message:  { success: false, error: 'Too many attempts. Please try again in 15 minutes.' },
  standardHeaders: true,
  legacyHeaders:   false,
})

// Rate limiter specifically for forgot password requests: 5 requests per hour per IP
const forgotPasswordLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max:      5,
  message:  { success: false, error: 'Too many password reset requests. Please try again in an hour.' },
  standardHeaders: true,
  legacyHeaders:   false,
})

const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max:      10,
  message:  { success: false, error: 'Too many verification attempts. Please try again in 15 minutes.' },
  standardHeaders: true,
  legacyHeaders:   false,
})

// Password change requires the current password; limit guessing with a
// stolen access token. Keyed per account when authenticated.
const passwordChangeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max:      5,
  message:  { success: false, error: 'Too many password change attempts. Please try again in 15 minutes.' },
  standardHeaders: true,
  legacyHeaders:   false,
  keyGenerator: (req) => (req.user?._id ? `user:${req.user._id}` : `ip:${req.ip}`),
})

// Reset-token validation and consumption.
const resetTokenLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max:      10,
  message:  { success: false, error: 'Too many password reset attempts. Please try again in 15 minutes.' },
  standardHeaders: true,
  legacyHeaders:   false,
})

module.exports = {
  standard, aiRoutes, authLimiter, forgotPasswordLimiter, otpLimiter,
  passwordChangeLimiter, resetTokenLimiter,
}
