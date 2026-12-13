// Identity helpers shared by the API layer, session-state storage, and
// AuthContext. The stored user object and the access token must agree
// on who is signed in; anything user-scoped (GET cache, unfinished
// quiz/interview/resume/chat state) keys off this identity so an
// account switch can never serve the previous account's data.

export const readStoredToken = () => {
  try {
    const raw = localStorage.getItem('pm_token')
    return raw ? JSON.parse(raw) : null
  } catch { return null }
}

export const readStoredUser = () => {
  try {
    const raw = localStorage.getItem('pm_user')
    return raw ? JSON.parse(raw) : null
  } catch { return null }
}

export const userIdOf = (user) => {
  const id = user?._id ?? user?.id
  return id === undefined || id === null || id === '' ? null : String(id)
}

export const tokenPayload = (token) => {
  try {
    if (typeof token !== 'string') return null
    const part = token.split('.')[1]
    if (!part) return null
    return JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')))
  } catch { return null }
}

export const tokenUserId = (token) => {
  const payload = tokenPayload(token)
  const id = payload?._id ?? payload?.sub
  return id === undefined || id === null || id === '' ? null : String(id)
}

export const tokenExpiryMs = (token) => {
  const payload = tokenPayload(token)
  return typeof payload?.exp === 'number' ? payload.exp * 1000 : null
}

// The signed-in identity, or null. The user object wins when present;
// the token payload covers the window where only the token was stored.
export const currentUserId = () =>
  userIdOf(readStoredUser()) || tokenUserId(readStoredToken())

// GET cache entries are per-account: the same URL for two accounts is
// two different responses and must never share an entry.
export const getCacheKey = (url, params, userId = currentUserId()) =>
  `${userId || 'anon'}|${url}|${JSON.stringify(params || {})}`

// Only in-app paths are valid return destinations after a forced
// login. Anything else (absolute URLs, protocol-relative //host,
// backslash tricks, public pages) falls back to the dashboard, so a
// crafted /login?from= link cannot bounce a freshly signed-in user
// off-site.
export const safeReturnPath = (path) => {
  if (typeof path !== 'string') return null
  if (path.includes('\\')) return null
  for (const ch of path) {
    const code = ch.codePointAt(0)
    if (code <= 0x1f || code === 0x7f) return null
  }
  if (path === '/app' || path.startsWith('/app/') || path.startsWith('/app?') || path.startsWith('/app#')) {
    return path
  }
  return null
}

// Login URL that remembers where the user was when the session died,
// so signing back in returns them there instead of the dashboard.
export const loginUrlWithReturn = () => {
  try {
    const here = safeReturnPath(
      window.location.pathname + window.location.search + window.location.hash)
    return here ? `/login?from=${encodeURIComponent(here)}` : '/login'
  } catch { return '/login' }
}
