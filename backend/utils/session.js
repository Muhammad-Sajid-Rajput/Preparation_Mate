const { withActivity } = require('./activity')

// Shared session issuing for login and email verification, so a newly
// verified user is signed in with exactly the same cookie, refresh-token
// digest storage, and sanitized payload as a normal login.
const sanitizeUser = (user) => {
  const payload = user.toObject ? user.toObject() : { ...user }
  delete payload.passwordHash
  delete payload.refreshTokenHash
  delete payload.prevRefreshTokenHash
  delete payload.prevRefreshTokenRotatedAt
  delete payload.tokenVersion
  delete payload.role
  delete payload.otpHash
  delete payload.otpExpiresAt
  delete payload.otpAttempts
  return withActivity(payload)
}

const issueSession = async (res, user, { signAccess, signRefresh, digestToken, cookieOptions }) => {
  const refreshToken = signRefresh(user._id, user.tokenVersion ?? 0)
  user.prevRefreshTokenHash = undefined
  user.prevRefreshTokenRotatedAt = undefined
  user.refreshTokenHash = digestToken(refreshToken)
  if (typeof user.save === 'function') await user.save()
  res.cookie('refreshToken', refreshToken, cookieOptions())
  return {
    accessToken: signAccess(user._id, user.tokenVersion ?? 0),
    user: sanitizeUser(user),
  }
}

module.exports = { sanitizeUser, issueSession }
