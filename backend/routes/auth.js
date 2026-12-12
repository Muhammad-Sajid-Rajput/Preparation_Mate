const express  = require('express')
const bcrypt   = require('bcrypt')
const jwt      = require('jsonwebtoken')
const crypto   = require('crypto')
const User     = require('../models/User')
const PasswordResetToken = require('../models/PasswordResetToken')
const { sendOTPEmail, sendResetLinkEmail, sendPasswordChangedEmail } = require('../utils/emailSender')
const { authLimiter, forgotPasswordLimiter, otpLimiter, resetTokenLimiter, refreshLimiter, logoutLimiter } = require('../middleware/rateLimiter')
const {
  isValidPassword, PASSWORD_POLICY_ERROR, hashPassword, verifyPassword,
  digestToken, tokenMatchesDigest, classifyRefreshToken,
} = require('../utils/credentials')
const { refreshCookieOptions, clearRefreshCookieOptions } = require('../config/cookies')
const { issueSession } = require('../utils/session')
const sessionDeps = () => ({ signAccess, signRefresh, digestToken, cookieOptions: refreshCookieOptions })
const router   = express.Router()

// Inline input validators
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const normalizeEmail = (e) => (typeof e === 'string' ? e.trim().toLowerCase() : null)
const isValidEmail = (e) => { const n = normalizeEmail(e); return !!n && n.length <= 254 && EMAIL_REGEX.test(n) }
const isValidName = (n) => typeof n === 'string' && n.trim().length >= 2 && n.trim().length <= 100

// Helper to retrieve and validate reset token status
const getValidResetToken = async (token) => {
  if (typeof token !== 'string' || !token || token.length > 512) {
    return { valid: false, errorType: 'invalid', error: 'Invalid password reset link.' }
  }
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex')
  const resetToken = await PasswordResetToken.findOne({ token_hash: tokenHash })
  
  if (!resetToken) {
    return { valid: false, errorType: 'invalid', error: 'Invalid password reset link.' }
  }
  if (resetToken.used_at) {
    return { valid: false, errorType: 'used', error: 'This password reset link has already been used.' }
  }
  if (resetToken.expires_at < new Date()) {
    return { valid: false, errorType: 'expired', error: 'This password reset link has expired.' }
  }
  return { valid: true, resetToken }
}

const signAccess  = (id, role, tokenVersion = 0) =>
  jwt.sign({ _id: id, role, tv: tokenVersion }, process.env.JWT_ACCESS_SECRET,
    { expiresIn: process.env.JWT_ACCESS_EXPIRES || '15m' })

const signRefresh = (id, tokenVersion = 0) =>
  jwt.sign({ _id: id, tv: tokenVersion, jti: crypto.randomUUID() }, process.env.JWT_REFRESH_SECRET,
    { expiresIn: process.env.JWT_REFRESH_EXPIRES || '7d' })


// POST /api/auth/check-email
router.post('/check-email', otpLimiter, async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email)
    if (!isValidEmail(email))
      return res.status(400).json({ success: false, error: 'Invalid email address' })
    // Do not reveal whether an account exists; registration handles duplicates.
    res.json({ success: true })
  } catch (err) { next(err) }
})

// POST /api/auth/register
router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const { name, password, goal } = req.body || {}
    const email = normalizeEmail(req.body?.email)
    if (typeof name !== 'string' || !email || typeof password !== 'string')
      return res.status(400).json({ success: false, error: 'All fields required' })
    if (!isValidName(name))
      return res.status(400).json({ success: false, error: 'Name must be between 2 and 100 characters' })
    if (!isValidEmail(email))
      return res.status(400).json({ success: false, error: 'Invalid email address' })
    if (!isValidPassword(password))
      return res.status(400).json({ success: false, error: PASSWORD_POLICY_ERROR })

    const exists = await User.findOne({ email })
    if (exists)
      return res.status(409).json({ success: false, error: 'Unable to register with these details. Try logging in or resetting your password.' })

    const passwordHash = await hashPassword(password)
    const otp          = crypto.randomInt(100000, 999999).toString()
    const otpHash      = await bcrypt.hash(otp, 10)

    const user = await User.create({
      name: name.trim(), email, passwordHash, goalPreference: ['exam','interview','both'].includes(goal) ? goal : 'exam',
      otpHash, otpExpiresAt: new Date(Date.now() + 10 * 60 * 1000), otpAttempts: 0,
    })

    // An OTP email failure must not be silent: the account exists but
    // cannot be verified until a code arrives. Log it server-side and
    // tell the client so it can offer resend instead of waiting.
    let emailSent = true
    await sendOTPEmail(email, otp, 'verify').catch((err) => {
      emailSent = false
      console.error('[auth] OTP verification email failed:', err.message)
    })

    res.status(201).json({ success: true, data: { userId: user._id, emailSent } })
  } catch (err) { next(err) }
})

// POST /api/auth/resend-otp
router.post('/resend-otp', authLimiter, async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email)
    if (!isValidEmail(email))
      return res.status(400).json({ success: false, error: 'Valid email required' })

    const user = await User.findOne({ email })
    const generic = { success: true, data: { message: 'If applicable, a new code has been sent.' } }
    if (!user || user.isVerified) return res.json(generic)

    const otp     = crypto.randomInt(100000, 999999).toString()
    user.otpHash      = await bcrypt.hash(otp, 10)
    user.otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000)
    user.otpAttempts  = 0
    await user.save()

    // Response stays generic (no account enumeration), but the
    // failure is logged instead of swallowed.
    await sendOTPEmail(email, otp, 'verify').catch((err) => {
      console.error('[auth] OTP resend email failed:', err.message)
    })
    res.json(generic)
  } catch (err) { next(err) }
})

// POST /api/auth/verify-email
router.post('/verify-email', otpLimiter, async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email)
    const otp = req.body?.otp
    if (!isValidEmail(email) || typeof otp !== 'string' || !/^\d{6}$/.test(otp))
      return res.status(400).json({ success: false, error: 'Invalid request' })

    // Claim one attempt atomically before comparing, so parallel guesses
    // cannot exceed the cap or lose increments.
    const user = await User.findOneAndUpdate(
      { email, otpHash: { $type: 'string' },
        $or: [{ otpAttempts: { $lt: 5 } }, { otpAttempts: { $exists: false } }] },
      { $inc: { otpAttempts: 1 } },
      { returnDocument: 'after' }
    )
    if (!user) {
      const existing = await User.findOne({ email })
      if (existing?.otpHash && (existing.otpAttempts || 0) >= 5) {
        await User.findOneAndUpdate(
          { _id: existing._id, otpHash: existing.otpHash },
          { $unset: { otpHash: '', otpExpiresAt: '' }, $set: { otpAttempts: 0 } }
        )
        return res.status(400).json({ success: false, error: 'Too many incorrect codes. Request a new code.' })
      }
      return res.status(400).json({ success: false, error: 'Invalid request' })
    }

    if (!user.otpExpiresAt || user.otpExpiresAt < new Date()) {
      await User.findOneAndUpdate(
        { _id: user._id, otpHash: user.otpHash },
        { $unset: { otpHash: '', otpExpiresAt: '' }, $set: { otpAttempts: 0 } }
      )
      return res.status(400).json({ success: false, error: 'OTP expired' })
    }

    const valid = await bcrypt.compare(otp, user.otpHash)
    if (!valid) {
      if ((user.otpAttempts || 0) >= 5) {
        await User.findOneAndUpdate(
          { _id: user._id, otpHash: user.otpHash },
          { $unset: { otpHash: '', otpExpiresAt: '' }, $set: { otpAttempts: 0 } }
        )
      }
      return res.status(400).json({ success: false, error: 'Invalid OTP' })
    }

    // Only clear the OTP that was actually verified; a resend racing this
    // request must not be wiped.
    const verifiedUser = await User.findOneAndUpdate(
      { _id: user._id, otpHash: user.otpHash },
      { $set: { isVerified: true, otpAttempts: 0 },
        $unset: { otpHash: '', otpExpiresAt: '' } },
      { returnDocument: 'after' }
    )
    if (!verifiedUser)
      return res.status(400).json({ success: false, error: 'Invalid request' })

    // Auto-login: verification proves mailbox ownership, so issue the
    // same session a login would instead of bouncing to the login page.
    const session = await issueSession(res, verifiedUser, sessionDeps())
    res.json({ success: true, data: { message: 'Email verified successfully.', ...session } })
  } catch (err) { next(err) }
})

// POST /api/auth/login
router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email)
    const password = req.body?.password
    if (!email || typeof password !== 'string' || !password)
      return res.status(400).json({ success: false, error: 'Email and password required' })
    if (!isValidEmail(email))
      return res.status(400).json({ success: false, error: 'Invalid email address' })
    const user = await User.findOne({ email })
    if (!user) {
      await verifyPassword(password, '$2b$12$' + 'A'.repeat(53))
      return res.status(401).json({ success: false, error: 'Invalid credentials' })
    }

    const valid = await verifyPassword(password, user.passwordHash)
    if (!valid)
      return res.status(401).json({ success: false, error: 'Invalid credentials' })

    if (!user.isVerified)
      return res.status(403).json({ success: false, error: 'Please verify your email before logging in.' })

    const session = await issueSession(res, user, sessionDeps())
    res.json({ success: true, data: session })
  } catch (err) { next(err) }
})

// POST /api/auth/refresh
router.post('/refresh', refreshLimiter, async (req, res, next) => {
  try {
    const token = req.cookies.refreshToken
    if (typeof token !== 'string' || !token)
      return res.status(401).json({ success: false, error: 'No refresh token' })

    let decoded
    try {
      decoded = jwt.verify(token, process.env.JWT_REFRESH_SECRET)
    } catch {
      res.clearCookie('refreshToken', clearRefreshCookieOptions())
      return res.status(401).json({ success: false, error: 'Session expired' })
    }
    const user = await User.findById(decoded._id)
    if (!user?.refreshTokenHash)
      return res.status(401).json({ success: false, error: 'Session expired' })

    if ((decoded.tv ?? 0) !== (user.tokenVersion ?? 0))
      return res.status(401).json({ success: false, error: 'Session expired' })

    // Stored values are SHA-256 digests. Legacy bcrypt hashes never match,
    // so pre-migration sessions end here and the user logs in again.
    const classification = classifyRefreshToken(
      token, user.refreshTokenHash, user.prevRefreshTokenHash)
    if (classification === 'reuse') {
      // Reuse of a rotated-out refresh token: revoke the session family.
      await User.findOneAndUpdate(
        { _id: user._id, prevRefreshTokenHash: user.prevRefreshTokenHash },
        { $unset: { refreshTokenHash: '', prevRefreshTokenHash: '' },
          $inc: { tokenVersion: 1 } }
      )
      res.clearCookie('refreshToken', clearRefreshCookieOptions())
      return res.status(401).json({ success: false, error: 'Invalid session' })
    }
    if (classification !== 'current') {
      res.clearCookie('refreshToken', clearRefreshCookieOptions())
      return res.status(401).json({ success: false, error: 'Invalid session' })
    }

    const newRefreshToken = signRefresh(user._id, user.tokenVersion ?? 0)
    // Claim the rotation atomically: only the request that still sees the
    // presented digest as current may rotate it.
    const rotated = await User.findOneAndUpdate(
      { _id: user._id, refreshTokenHash: user.refreshTokenHash,
        tokenVersion: user.tokenVersion ?? 0 },
      { $set: {
          prevRefreshTokenHash: user.refreshTokenHash,
          refreshTokenHash: digestToken(newRefreshToken),
        } },
      { returnDocument: 'after' }
    )
    if (!rotated) {
      // A parallel refresh rotated first; this token is now rotated out.
      res.clearCookie('refreshToken', clearRefreshCookieOptions())
      return res.status(401).json({ success: false, error: 'Invalid session' })
    }
    res.cookie('refreshToken', newRefreshToken, refreshCookieOptions())

    res.json({ success: true, data: {
      accessToken: signAccess(user._id, user.role, user.tokenVersion ?? 0),
    }})
  } catch (err) { next(err) }
})

// POST /api/auth/logout
router.post('/logout', logoutLimiter, async (req, res, next) => {
  try {
    const token = req.cookies.refreshToken
    if (token) {
      try {
        const decoded = jwt.verify(token, process.env.JWT_REFRESH_SECRET)
        const user = decoded && await User.findById(decoded._id)
        if (user?.refreshTokenHash && tokenMatchesDigest(token, user.refreshTokenHash)) {
          await User.findByIdAndUpdate(decoded._id, {
            $unset: { refreshTokenHash: '', prevRefreshTokenHash: '' }
          })
        }
      } catch (err) {}
    }
    res.clearCookie('refreshToken', clearRefreshCookieOptions())
    res.json({ success: true })
  } catch (err) { next(err) }
})

// POST /api/auth/forgot-password
router.post('/forgot-password', forgotPasswordLimiter, async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email)
    if (!isValidEmail(email)) {
      // Return 200 even for invalid email format to match generic behavior, or 400. Let's return generic success for security.
      return res.json({ success: true, data: { message: 'If an account exists for this email, a password reset link has been sent.' } })
    }

    const user = await User.findOne({ email })
    if (user) {
      // Generate a cryptographically secure random token
      const rawToken = crypto.randomBytes(32).toString('hex')
      // Store a SHA-256 hash so the raw token never touches the DB
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex')
      
      await PasswordResetToken.create({
        user_id: user._id,
        token_hash: tokenHash,
        expires_at: new Date(Date.now() + 30 * 60 * 1000) // 30 min expiration
      })

      const resetLink = `${process.env.CLIENT_URL}/reset-password?token=${rawToken}`
      await sendResetLinkEmail(user.email, resetLink).catch((err) => {
        console.error('[auth] Password reset email failed:', err.message)
      })
    }
    // Always return generic success to prevent user enumeration
    res.json({ success: true, data: { message: 'If an account exists for this email, a password reset link has been sent.' } })
  } catch (err) { next(err) }
})

// POST /api/auth/validate-reset-token (token in body, never in the URL)
// GET is kept for already-delivered links; access logs redact the token.
const validateResetTokenHandler = async (req, res, next) => {
  try {
    const token = req.body?.token ?? req.query?.token
    const check = await getValidResetToken(token)
    if (!check.valid) {
      return res.status(400).json({ success: false, errorType: check.errorType, error: check.error })
    }
    res.json({ success: true, message: 'Token is valid' })
  } catch (err) { next(err) }
}
router.post('/validate-reset-token', resetTokenLimiter, validateResetTokenHandler)
router.get('/validate-reset-token', resetTokenLimiter, validateResetTokenHandler)

// POST /api/auth/reset-password
router.post('/reset-password', resetTokenLimiter, async (req, res, next) => {
  try {
    const { token, newPassword } = req.body || {}
    if (typeof token !== 'string' || !token) {
      return res.status(400).json({ success: false, errorType: 'invalid', error: 'Invalid password reset link.' })
    }
    if (!isValidPassword(newPassword)) {
      return res.status(400).json({ success: false, error: PASSWORD_POLICY_ERROR })
    }

    const check = await getValidResetToken(token)
    if (!check.valid) {
      return res.status(400).json({ success: false, errorType: check.errorType, error: check.error })
    }
    const { resetToken } = check

    const user = await User.findById(resetToken.user_id)
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found.' })
    }

    // Claim the token atomically so parallel submissions cannot both
    // reset the password; exactly one wins.
    const claimed = await PasswordResetToken.findOneAndUpdate(
      { _id: resetToken._id, used_at: null, expires_at: { $gt: new Date() } },
      { $set: { used_at: new Date() } },
      { returnDocument: 'after' }
    )
    if (!claimed) {
      return res.status(400).json({ success: false, errorType: 'used', error: 'This password reset link has already been used.' })
    }

    user.passwordHash = await hashPassword(newPassword)
    // Revoke refresh tokens and invalidate active sessions.
    user.refreshTokenHash = undefined
    user.prevRefreshTokenHash = undefined
    user.tokenVersion = (user.tokenVersion ?? 0) + 1
    await user.save()

    // Invalidate all other active reset tokens for that user.
    await PasswordResetToken.updateMany(
      { user_id: user._id, used_at: null },
      { $set: { used_at: new Date() } }
    )

    await sendPasswordChangedEmail(user.email).catch((err) => {
      console.error('[auth] Password changed email failed:', err.message)
    })

    res.clearCookie('refreshToken', clearRefreshCookieOptions())
    res.json({ success: true, data: { message: 'Password changed successfully.' } })
  } catch (err) { next(err) }
})

module.exports = router
