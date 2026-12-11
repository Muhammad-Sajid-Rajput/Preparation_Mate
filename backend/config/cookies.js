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

const refreshCookieOptions = (env = process.env) => {
  const sameSite = resolveSameSite(env)
  return {
    httpOnly: true,
    // Browsers reject sameSite 'none' without secure.
    secure: sameSite === 'none' || env.NODE_ENV === 'production',
    sameSite,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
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
  resolveSameSite,
  refreshCookieOptions,
  clearRefreshCookieOptions,
}
