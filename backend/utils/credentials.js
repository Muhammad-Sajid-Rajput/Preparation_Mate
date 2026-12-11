const bcrypt = require('bcrypt')
const crypto = require('crypto')

// bcrypt only uses the first 72 bytes of its input. Passwords are capped
// at 72 bytes when set so two different passwords can never silently
// become equivalent through truncation. Existing longer passwords can
// still be verified at login (legacy hashes), but any password set from
// now on (register, change, reset) must fit the cap.
const MAX_PASSWORD_BYTES = 72

const passwordByteLength = (p) => Buffer.byteLength(p, 'utf8')

const isValidPassword = (p) => {
  if (typeof p !== 'string') return false
  if (p.length < 8) return false
  if (passwordByteLength(p) > MAX_PASSWORD_BYTES) return false
  if (!/[A-Z]/.test(p)) return false
  if (!/[a-z]/.test(p)) return false
  if (!/[0-9]/.test(p)) return false
  if (!/[^A-Za-z0-9]/.test(p)) return false
  return true
}

const PASSWORD_POLICY_ERROR =
  'Password must be 8 to 72 bytes and include uppercase, lowercase, a number, and a special character'

const hashPassword = (password) => bcrypt.hash(password, 12)

const verifyPassword = async (password, passwordHash) => {
  if (typeof password !== 'string' || !password) return false
  if (typeof passwordHash !== 'string' || !passwordHash) return false
  // Bound bcrypt input size; legitimate passwords are far below this.
  if (password.length > 1024) return false
  return bcrypt.compare(password, passwordHash).catch(() => false)
}

// Refresh tokens are long random JWTs, so a fast SHA-256 digest is the
// right storage form (same as password reset tokens). bcrypt must not be
// used here: its 72-byte truncation made every refresh token for a user
// compare equal, defeating rotation and reuse detection.
// Migration: stored bcrypt hashes never match a digest, so sessions
// issued before this change are treated as invalid and the user simply
// logs in again. There is deliberately no bcrypt fallback.
const digestToken = (token) =>
  crypto.createHash('sha256').update(token).digest('hex')

const tokenMatchesDigest = (token, storedDigest) => {
  if (typeof token !== 'string' || !token) return false
  if (typeof storedDigest !== 'string') return false
  if (!/^[0-9a-f]{64}$/.test(storedDigest)) return false
  const candidate = Buffer.from(digestToken(token), 'hex')
  const stored = Buffer.from(storedDigest, 'hex')
  return candidate.length === stored.length &&
    crypto.timingSafeEqual(candidate, stored)
}

// Classify a presented refresh token against the stored digests.
// 'current': the live token, rotate it. 'reuse': a rotated-out token was
// presented again, revoke the session family. 'invalid': anything else,
// including legacy bcrypt hashes from before digest storage.
const classifyRefreshToken = (token, currentDigest, prevDigest) => {
  if (tokenMatchesDigest(token, currentDigest)) return 'current'
  if (tokenMatchesDigest(token, prevDigest)) return 'reuse'
  return 'invalid'
}

const SENSITIVE_QUERY_PARAMS = ['token', 'code', 'password', 'otp', 'secret']

// Redact sensitive query values before a URL reaches the access log.
const redactSensitiveUrl = (url) => {
  if (typeof url !== 'string') return url
  return url.replace(/([?&][^=&#]+)=([^&#]*)/g, (match, key) => {
    const name = key.slice(1).toLowerCase()
    return SENSITIVE_QUERY_PARAMS.includes(name) ? `${key}=[redacted]` : match
  })
}

module.exports = {
  MAX_PASSWORD_BYTES,
  PASSWORD_POLICY_ERROR,
  isValidPassword,
  hashPassword,
  verifyPassword,
  digestToken,
  tokenMatchesDigest,
  classifyRefreshToken,
  redactSensitiveUrl,
}
