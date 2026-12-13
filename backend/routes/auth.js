const { logger } = require('../utils/logger')
const express  = require('express')
const bcrypt   = require('bcrypt')
const crypto   = require('crypto')
const User     = require('../models/User')
const PasswordResetToken = require('../models/PasswordResetToken')
const { sendOTPEmail, sendResetLinkEmail, sendPasswordChangedEmail, sendAccountExistsEmail } = require('../utils/emailSender')
const {
  registerLimiters, loginLimiters, resendOtpLimiters, forgotPasswordLimiters,
  otpLimiters, resetTokenLimiter, refreshLimiter, logoutLimiter,
} = require('../middleware/rateLimiter')
const { requireTrustedOrigin } = require('../middleware/cookieOrigin')
const {
  isValidPassword, PASSWORD_POLICY_ERROR, hashPassword, verifyPassword,
  digestToken, tokenMatchesDigest, classifyRefreshToken,
  isWithinRefreshGrace, decodeTokenPayload,
  signAccessToken, signRefreshToken, verifyRefreshToken,
} = require('../utils/credentials')
const { refreshCookieOptions, clearRefreshCookieOptions } = require('../config/cookies')
const { normalizeClientUrl } = require('../config/env')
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

// Pinned-algorithm, issuer/audience-carrying tokens (utils/credentials).
const signAccess = signAccessToken
const signRefresh = signRefreshToken

// Per-account cap on password-reset tokens minted per hour, enforced in
// the database so it survives restarts and complements the in-memory
// per-account request limiter.
const MAX_RESET_TOKENS_PER_ACCOUNT_PER_HOUR = 3


// POST /api/auth/check-email
router.post('/check-email', ...otpLimiters, async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email)
    if (!isValidEmail(email))
      return res.status(400).json({ success: false, error: 'Invalid email address' })
    // Do not reveal whether an account exists; registration handles duplicates.
    res.json({ success: true })
  } catch (err) { next(err) }
})

// POST /api/auth/register
router.post('/register', ...registerLimiters, async (req, res, next) => {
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

    // Anti-enumeration: a duplicate email gets the same 201 shape and
    // roughly the same timing as a fresh registration (same bcrypt work,
    // an email is sent either way), so neither status nor response time
    // reveals whether the account exists. The account owner is told by
    // email instead; no account is created or changed. The returned
    // userId for a duplicate is a random ObjectId-shaped value that
    // identifies nothing.
    const duplicateResponse = async () => {
      await hashPassword(password)
      await bcrypt.hash(crypto.randomInt(100000, 999999).toString(), 10)
      let emailSent = true
      await sendAccountExistsEmail(email).catch((err) => {
        emailSent = false
        logger.error('auth_log', { message: '[auth] Account-exists email failed:', error: err.message })
      })
      return res.status(201).json({
        success: true,
        data: { userId: crypto.randomBytes(12).toString('hex'), emailSent },
      })
    }

    const exists = await User.findOne({ email })
    if (exists) return duplicateResponse()

    const passwordHash = await hashPassword(password)
    const otp          = crypto.randomInt(100000, 999999).toString()
    const otpHash      = await bcrypt.hash(otp, 10)

    let user
    try {
      user = await User.create({
        name: name.trim(), email, passwordHash, goalPreference: ['exam','interview','both','learning'].includes(goal) ? goal : 'exam',
        otpHash, otpExpiresAt: new Date(Date.now() + 10 * 60 * 1000), otpAttempts: 0,
      })
    } catch (err) {
      // Lost a registration race on the unique email index: same
      // indistinguishable duplicate response, not a 500.
      if (err?.code === 11000) return duplicateResponse()
      throw err
    }

    // An OTP email failure must not be silent: the account exists but
    // cannot be verified until a code arrives. Log it server-side and
    // tell the client so it can offer resend instead of waiting.
    let emailSent = true
    await sendOTPEmail(email, otp, 'verify').catch((err) => {
      emailSent = false
      logger.error('auth_log', { message: '[auth] OTP verification email failed:', error: err.message })
    })

    res.status(201).json({ success: true, data: { userId: user._id, emailSent } })
  } catch (err) { next(err) }
})

// POST /api/auth/resend-otp
router.post('/resend-otp', ...resendOtpLimiters, async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email)
    if (!isValidEmail(email))
      return res.status(400).json({ success: false, error: 'Valid email required' })

    const user = await User.findOne({ email })
    const generic = { success: true, data: { message: 'If applicable, a new code has been sent.' } }
    if (!user || user.isVerified) {
      // Spend the same bcrypt time as the real path so response timing
      // does not reveal whether an unverified account exists.
      await bcrypt.hash(crypto.randomInt(100000, 999999).toString(), 10)
      return res.json(generic)
    }

    const otp     = crypto.randomInt(100000, 999999).toString()
    user.otpHash      = await bcrypt.hash(otp, 10)
    user.otpExpiresAt = new Date(Date.now() + 10 * 60 * 1000)
    // otpAttempts deliberately persists across resends: resetting it
    // here gave an attacker a fresh guess budget with every new code.
    // Attempts reset only on success, expiry, or burn (verify-email),
    // and resends themselves are capped per account by the limiter.
    await user.save()

    // Response stays generic (no account enumeration) and is not gated
    // on the mail send, so send latency cannot enumerate either. The
    // failure is logged instead of swallowed.
    sendOTPEmail(email, otp, 'verify').catch((err) => {
      logger.error('auth_log', { message: '[auth] OTP resend email failed:', error: err.message })
    })
    res.json(generic)
  } catch (err) { next(err) }
})

// POST /api/auth/verify-email
router.post('/verify-email', ...otpLimiters, async (req, res, next) => {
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
router.post('/login', ...loginLimiters, async (req, res, next) => {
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
router.post('/refresh', requireTrustedOrigin, refreshLimiter, async (req, res, next) => {
  try {
    const token = req.cookies.refreshToken
    if (typeof token !== 'string' || !token)
      return res.status(401).json({ success: false, error: 'No refresh token' })

    // Parallel tabs share one cookie jar. When two tabs refresh at
    // once both present the same token; the winner rotates it and
    // puts the new cookie in the jar, the loser then presents a
    // rotated-out token. Within the grace window the loser gets an
    // access token only: no second rotation, and its response must
    // never clear the winner's cookie. After the window a rotated-out
    // token is reuse and revokes the session family.
    const issueAccessOnly = (user) => res.json({ success: true, data: {
      accessToken: signAccess(user._id, user.tokenVersion ?? 0),
    }})
    const isGraceLoser = (user) => Boolean(user?.refreshTokenHash)
      && classifyRefreshToken(token, user.refreshTokenHash, user.prevRefreshTokenHash) === 'reuse'
      && isWithinRefreshGrace(user.prevRefreshTokenRotatedAt)

    let decoded
    try {
      decoded = verifyRefreshToken(token)
    } catch {
      // The loser's token can even expire in flight after the winner
      // rotated. The unverified payload only locates the account;
      // the digest match inside isGraceLoser proves possession.
      const payload = decodeTokenPayload(token)
      const user = payload?._id && await User.findById(payload._id).catch(() => null)
      if (user && (payload.tv ?? 0) === (user.tokenVersion ?? 0) && isGraceLoser(user))
        return issueAccessOnly(user)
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
      if (isGraceLoser(user)) return issueAccessOnly(user)
      // Reuse of a rotated-out refresh token: revoke the session family.
      await User.findOneAndUpdate(
        { _id: user._id, prevRefreshTokenHash: user.prevRefreshTokenHash },
        { $unset: {
            refreshTokenHash: '', prevRefreshTokenHash: '',
            prevRefreshTokenRotatedAt: '',
          },
          $inc: { tokenVersion: 1 } }
      )
      res.clearCookie('refreshToken', clearRefreshCookieOptions())
      return res.status(401).json({ success: false, error: 'Invalid session' })
    }
    if (classification !== 'current') {
      // A token two rotations behind can be a slower parallel tab;
      // while the latest rotation is inside the grace window, do not
      // clear the cookie the winner just set. The client retries once
      // and presents the current cookie from the shared jar.
      if (!isWithinRefreshGrace(user.prevRefreshTokenRotatedAt))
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
          prevRefreshTokenRotatedAt: new Date(),
          refreshTokenHash: digestToken(newRefreshToken),
        } },
      { returnDocument: 'after' }
    )
    if (!rotated) {
      // The claim failed: either a parallel refresh rotated first
      // (this token is now rotated out inside the grace window) or
      // the session was replaced or revoked underneath us. Re-read
      // and only issue for the grace case, leaving the winner's
      // cookie in the shared jar untouched either way.
      const fresh = await User.findById(user._id).catch(() => null)
      if (fresh && (decoded.tv ?? 0) === (fresh.tokenVersion ?? 0) && isGraceLoser(fresh))
        return issueAccessOnly(fresh)
      return res.status(401).json({ success: false, error: 'Invalid session' })
    }
    res.cookie('refreshToken', newRefreshToken, refreshCookieOptions())

    return issueAccessOnly(user)
  } catch (err) { next(err) }
})

// POST /api/auth/logout
router.post('/logout', requireTrustedOrigin, logoutLimiter, async (req, res, next) => {
  try {
    const token = req.cookies.refreshToken
    if (typeof token === 'string' && token) {
      try {
        const decoded = verifyRefreshToken(token)
        const user = decoded && await User.findById(decoded._id)
        // Current token, or the just-rotated-out one from a parallel
        // tab: either proves this browser holds the session. Revoke
        // the refresh family and bump tokenVersion so outstanding
        // access tokens die now instead of living out their 15
        // minutes. An unmatched token revokes nothing.
        const classification = user && classifyRefreshToken(
          token, user.refreshTokenHash, user.prevRefreshTokenHash)
        if (user?.refreshTokenHash
          && (classification === 'current' || classification === 'reuse')) {
          await User.findOneAndUpdate(
            { _id: user._id, refreshTokenHash: user.refreshTokenHash },
            { $unset: {
                refreshTokenHash: '', prevRefreshTokenHash: '',
                prevRefreshTokenRotatedAt: '',
              },
              $inc: { tokenVersion: 1 } }
          )
        }
      } catch {}
    }
    res.clearCookie('refreshToken', clearRefreshCookieOptions())
    res.json({ success: true })
  } catch (err) { next(err) }
})

// POST /api/auth/forgot-password
router.post('/forgot-password', ...forgotPasswordLimiters, async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email)
    if (!isValidEmail(email)) {
      // Return 200 even for invalid email format to match generic behavior, or 400. Let's return generic success for security.
      return res.json({ success: true, data: { message: 'If an account exists for this email, a password reset link has been sent.' } })
    }

    const user = await User.findOne({ email })
    if (user) {
      // Per-account cap in the database (survives restarts, complements
      // the in-memory limiter): past it, mint nothing and send nothing,
      // with the same generic response either way.
      const mintedLastHour = await PasswordResetToken.countDocuments({
        user_id: user._id,
        created_at: { $gte: new Date(Date.now() - 60 * 60 * 1000) },
      })
      if (mintedLastHour < MAX_RESET_TOKENS_PER_ACCOUNT_PER_HOUR) {
        // Reissue invalidates every earlier unused token, so at most
        // one reset link per account is ever live.
        await PasswordResetToken.updateMany(
          { user_id: user._id, used_at: null },
          { $set: { used_at: new Date() } }
        )
        // Generate a cryptographically secure random token
        const rawToken = crypto.randomBytes(32).toString('hex')
        // Store a SHA-256 hash so the raw token never touches the DB
        const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex')

        await PasswordResetToken.create({
          user_id: user._id,
          token_hash: tokenHash,
          expires_at: new Date(Date.now() + 30 * 60 * 1000) // 30 min expiration
        })

        const clientUrl = normalizeClientUrl(process.env.CLIENT_URL)
        const resetLink = clientUrl + '/reset-password?token' + '=' + rawToken
        // Not awaited: mail-send latency must not enumerate accounts,
        // and the generic response cannot report a send failure anyway.
        sendResetLinkEmail(user.email, resetLink).catch((err) => {
          logger.error('auth_log', { message: '[auth] Password reset email failed:', error: err.message })
        })
      }
    } else {
      // Match the token-hash work of the real path; the response is
      // already identical, this narrows the timing gap.
      crypto.createHash('sha256').update(crypto.randomBytes(32)).digest('hex')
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
      // Token for a deleted account: burn it and answer like any other
      // invalid link instead of revealing the account is gone.
      await PasswordResetToken.updateOne(
        { _id: resetToken._id, used_at: null },
        { $set: { used_at: new Date() } }
      )
      return res.status(400).json({ success: false, errorType: 'invalid', error: 'Invalid password reset link.' })
    }

    // Hash before claiming, so a hashing failure leaves the token live.
    const passwordHash = await hashPassword(newPassword)

    // Claim the token atomically so parallel submissions cannot both
    // reset the password; exactly one wins. The burn is only committed
    // once the new password is saved: if the save fails, the claim is
    // rolled back and the link stays usable instead of stranding the
    // user with a burned token and the old password.
    const claimedAt = new Date()
    const claimed = await PasswordResetToken.findOneAndUpdate(
      { _id: resetToken._id, used_at: null, expires_at: { $gt: new Date() } },
      { $set: { used_at: claimedAt } },
      { returnDocument: 'after' }
    )
    if (!claimed) {
      return res.status(400).json({ success: false, errorType: 'used', error: 'This password reset link has already been used.' })
    }

    try {
      user.passwordHash = passwordHash
      // Revoke refresh tokens and invalidate active sessions.
      user.refreshTokenHash = undefined
      user.prevRefreshTokenHash = undefined
      user.prevRefreshTokenRotatedAt = undefined
      user.tokenVersion = (user.tokenVersion ?? 0) + 1
      await user.save()
    } catch (err) {
      await PasswordResetToken.updateOne(
        { _id: resetToken._id, used_at: claimedAt },
        { $set: { used_at: null } }
      ).catch((rollbackErr) => {
        logger.error('auth_log', { message: '[auth] Reset token rollback failed:', error: rollbackErr.message })
      })
      throw err
    }

    // Invalidate all other active reset tokens for that user.
    await PasswordResetToken.updateMany(
      { user_id: user._id, used_at: null },
      { $set: { used_at: new Date() } }
    )

    await sendPasswordChangedEmail(user.email).catch((err) => {
      logger.error('auth_log', { message: '[auth] Password changed email failed:', error: err.message })
    })

    res.clearCookie('refreshToken', clearRefreshCookieOptions())
    res.json({ success: true, data: { message: 'Password changed successfully.' } })
  } catch (err) { next(err) }
})

module.exports = router
