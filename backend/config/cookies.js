// Refresh-token cookie options, driven by the deployment topology.
//
// Frontend and backend on different sites (for example Vercel plus
// Render) need sameSite 'none' with secure, or the browser will not
// send the refresh cookie and the session dies when the access token
// expires. Same-site production deploys should set
// COOKIE_SAMESITE=strict. Development defaults to strict without
// secure so plain http://localhost works.
const VALID_SAMESITE = ['strict', 'lax', 'none']

const resolveSameSite = (env = process.env) => {
  const configured = typeof env.COOKIE_SAMESITE === 'string'
    ? env.COOKIE_SAMESITE.trim().toLowerCase()
    : ''
  if (VALID_SAMESITE.includes(configured)) return configured
  return env.NODE_ENV === 'production' ? 'none' : 'strict'
}

// Cookie lifetime must match the refresh token it carries
// (JWT_REFRESH_EXPIRES, same "15m"/"7d" shape env validation
// enforces). A fixed 7d maxAge outlived shorter tokens, leaving a
// dead cookie the browser kept presenting, and cut longer sessions
// off early. Invalid values fall back to the 7d token default;
// validateEnv rejects them at startup.
const DURATION_MS = { s: 1000, m: 60 * 1000, h: 60 * 60 * 1000, d: 24 * 60 * 60 * 1000 }
const DEFAULT_REFRESH_MAX_AGE_MS = 7 * DURATION_MS.d

const parseDurationMs = (value) => {
  const match = typeof value === 'string' && /^([1-9]\d*)(s|m|h|d)$/.exec(value.trim())
  return match ? Number(match[1]) * DURATION_MS[match[2]] : null
}

const refreshCookieMaxAgeMs = (env = process.env) =>
  parseDurationMs(env.JWT_REFRESH_EXPIRES) ?? DEFAULT_REFRESH_MAX_AGE_MS

const refreshCookieOptions = (env = process.env) => {
  const sameSite = resolveSameSite(env)
  return {
    httpOnly: true,
    // Browsers reject sameSite 'none' without secure.
    secure: sameSite === 'none' || env.NODE_ENV === 'production',
    sameSite,
    path: '/',
    maxAge: refreshCookieMaxAgeMs(env),
  }
}

// clearCookie only removes the cookie when these attributes match
// the ones it was set with, so derive them from the same helper.
const clearRefreshCookieOptions = (env = process.env) => {
  const { maxAge, ...options } = refreshCookieOptions(env)
  return options
}

module.exports = {
  VALID_SAMESITE,
  parseDurationMs,
  refreshCookieMaxAgeMs,
  refreshCookieOptions,
  clearRefreshCookieOptions,
}
