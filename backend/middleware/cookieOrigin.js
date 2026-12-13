// CSRF guard for cookie-authenticated POSTs (refresh, logout).
//
// In the default production topology the refresh cookie is
// SameSite=None (cross-site frontend), so any site can POST to these
// endpoints with the cookie attached and churn rotation or log the
// user out. Browsers send an Origin header on every cross-site POST
// (and on same-site fetch POSTs), so requiring Origin to match the
// configured frontend origin (CLIENT_URL) blocks the form-post attack
// while the real frontend, which is exactly that origin, passes.
//
// A request with no Origin and no Referer is allowed: non-browser API
// clients do not send Origin, and a browser form cannot suppress it.
// A Referer that disagrees with CLIENT_URL is blocked even when Origin
// is absent. Sec-Fetch-Site is deliberately not used: the legitimate
// cross-site frontend is cross-site too.
const { normalizeClientUrl } = require('../config/env')

const configuredOrigin = (env = process.env) => {
  if (!env.CLIENT_URL) return null
  // Normalized so a trailing slash in CLIENT_URL cannot make the
  // configured origin unmatchable.
  const origin = normalizeClientUrl(env.CLIENT_URL)
  try {
    return new URL(origin).origin
  } catch {
    return null
  }
}

const headerOrigin = (value) => {
  if (typeof value !== 'string' || !value) return null
  try {
    return new URL(value).origin
  } catch {
    return 'invalid'
  }
}

const isTrustedOrigin = (req, env = process.env) => {
  const allowed = configuredOrigin(env)
  const origin = headerOrigin(req.headers?.origin)
  if (origin !== null) {
    // Fail closed when CLIENT_URL is unusable: an Origin we cannot
    // compare must not be waved through in production.
    return allowed !== null && origin === allowed
  }
  const referer = headerOrigin(req.headers?.referer || req.headers?.referrer)
  if (referer !== null) {
    return allowed !== null && referer === allowed
  }
  return true
}

const requireTrustedOrigin = (req, res, next) => {
  if (isTrustedOrigin(req)) return next()
  return res.status(403).json({ success: false, error: 'Forbidden origin' })
}

module.exports = { isTrustedOrigin, requireTrustedOrigin }
