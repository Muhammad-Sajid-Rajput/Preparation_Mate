const bcrypt = require('bcrypt')
const crypto = require('crypto')
const jwt = require('jsonwebtoken')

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

// Parallel tabs share one refresh cookie, so two tabs refreshing at
// once both present the same token: one rotates it, the other then
// presents a rotated-out token through no fault of its own. Within a
// short grace window after rotation that loser is issued an access
// token without rotating again and without touching the winner's
// cookie. A rotated-out token presented after the window is reuse
// and revokes the session family as before.
const REFRESH_ROTATION_GRACE_MS = 30 * 1000

const isWithinRefreshGrace = (rotatedAt, now = Date.now()) => {
  if (!rotatedAt) return false
  const at = rotatedAt instanceof Date ? rotatedAt.getTime() : Number(rotatedAt)
  return Number.isFinite(at) && now - at >= 0 && now - at <= REFRESH_ROTATION_GRACE_MS
}

const SENSITIVE_QUERY_PARAMS = new Set([
  'token', 'code', 'password', 'otp', 'secret',
  'refreshtoken', 'refresh_token', 'accesstoken', 'access_token',
  'api_key', 'apikey', 'api-key', 'authorization', 'auth',
  'client_secret', 'private_key', 'session', 'cookie',
])

// Exact names above plus anything containing a sensitive fragment,
// so a future param like resetToken or gemini_api_key is redacted
// without waiting for someone to add it to the list.
const SENSITIVE_PARAM_FRAGMENT = /(token|secret|password|api[_-]?key|otp|authorization)/i

const isSensitiveQueryParam = (name) =>
  SENSITIVE_QUERY_PARAMS.has(name) || SENSITIVE_PARAM_FRAGMENT.test(name)

// Redact sensitive query values before a URL reaches the access log.
const redactSensitiveUrl = (url) => {
  if (typeof url !== 'string') return url
  return url.replace(/([?&][^=&#]+)=([^&#]*)/g, (match, key) => {
    const name = key.slice(1).toLowerCase()
    return isSensitiveQueryParam(name) ? `${key}=[redacted]` : match
  })
}

// JWT signing/verification, one place so every token carries the same
// pinned algorithm, issuer, and audience. Verification pins HS256 (an
// alg-confusion token signed with another algorithm is rejected even if
// it was made with the right secret) and checks iss/aud when present.
// Tokens issued before iss/aud existed carry neither claim; they are
// accepted until they expire (access 15m, refresh 7d) instead of
// forcing every session to log in again, and every newly issued token
// carries both claims.
const JWT_ISSUER = 'preparation-mate'
const JWT_AUDIENCE = 'preparation-mate-client'
const JWT_ALGORITHM = 'HS256'

const signAccessToken = (id, tokenVersion = 0) =>
  jwt.sign({ _id: id, tv: tokenVersion }, process.env.JWT_ACCESS_SECRET, {
    algorithm: JWT_ALGORITHM,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    expiresIn: process.env.JWT_ACCESS_EXPIRES || '15m',
  })

const signRefreshToken = (id, tokenVersion = 0) =>
  jwt.sign(
    { _id: id, tv: tokenVersion, jti: crypto.randomUUID() },
    process.env.JWT_REFRESH_SECRET,
    {
      algorithm: JWT_ALGORITHM,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      expiresIn: process.env.JWT_REFRESH_EXPIRES || '7d',
    }
  )

const verifyJwt = (token, secret) => {
  const decoded = jwt.verify(token, secret, { algorithms: [JWT_ALGORITHM] })
  if (decoded.iss !== undefined && decoded.iss !== JWT_ISSUER) {
    throw new Error('Invalid token issuer')
  }
  if (decoded.aud !== undefined) {
    const audiences = Array.isArray(decoded.aud) ? decoded.aud : [decoded.aud]
    if (!audiences.includes(JWT_AUDIENCE)) throw new Error('Invalid token audience')
  }
  return decoded
}

const verifyAccessToken = (token) => verifyJwt(token, process.env.JWT_ACCESS_SECRET)
const verifyRefreshToken = (token) => verifyJwt(token, process.env.JWT_REFRESH_SECRET)

// Unverified payload, only to locate the account for a token that
// failed verification (for example the parallel-tab loser whose
// rotated-out token expired in flight). Callers must still prove
// possession by matching the token digest before trusting anything.
const decodeTokenPayload = (token) => {
  try { return jwt.decode(token) } catch { return null }
}

module.exports = {
  PASSWORD_POLICY_ERROR,
  isValidPassword,
  hashPassword,
  verifyPassword,
  digestToken,
  tokenMatchesDigest,
  classifyRefreshToken,
  REFRESH_ROTATION_GRACE_MS,
  isWithinRefreshGrace,
  decodeTokenPayload,
  redactSensitiveUrl,
  JWT_ISSUER,
  JWT_AUDIENCE,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
}
