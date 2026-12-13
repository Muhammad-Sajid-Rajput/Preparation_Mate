import axios from 'axios'
import { APP_CONFIG } from '../config/app.config'
import {
  readStoredToken, tokenExpiryMs, tokenUserId, currentUserId,
  getCacheKey, loginUrlWithReturn,
} from '../utils/authSession'
import { clearAllPrivateSessionState } from '../utils/sessionState'

const api = axios.create({
  baseURL:  APP_CONFIG.apiBaseUrl,
  timeout:  APP_CONFIG.apiTimeouts.default,
  headers:  { 'Content-Type': 'application/json' },
  withCredentials: true, // send the httpOnly refresh cookie
})

const storedToken = readStoredToken

// --- GET dedupe + short cache -------------------------------------------
// Many components legitimately ask for the same data (AppShell mission
// badge + TodaysMission, AuthContext getMe + Dashboard refreshUser,
// AppShell notes + chat/profile). Without this, every mount, route
// change, StrictMode double-effect and HMR update refetched everything
// and tripped the backend rate limiter (429 flood).
// Identical GETs share one in-flight request and reuse the response for
// 30s. Any mutation clears the whole cache, so post-write reads are
// never stale. Polling/retry callers pass { forceFresh: true }.
// Cache keys are user-scoped: an account switch (including in another
// tab) can never be served the previous account's cached responses.
const GET_TTL_MS = 30 * 1000
const getCache = new Map() // key -> { at, promise }
export const clearGetCache = () => getCache.clear()

// The session is really gone (refresh rejected). Clear every trace of
// the account from this tab, cache and unfinished state included, and
// go to login remembering the current page as the return destination.
export const clearSessionAndRedirectToLogin = () => {
  clearGetCache()
  clearAllPrivateSessionState()
  try {
    localStorage.removeItem('pm_token')
    localStorage.removeItem('pm_user')
  } catch { /* blocked */ }
  window.location.href = loginUrlWithReturn()
}

// Access tokens live 15 minutes. Sending an expired one guarantees a
// 401 in the console and the server log before the response
// interceptor refreshes and retries, so check the JWT expiry first
// and refresh proactively (single-flight) when it is expired or
// about to expire. Auth calls are excluded: login/register must not
// wait on a refresh, and refresh itself must not recurse. Every
// caller, chat streaming included, goes through this single-flight so
// parallel refreshes cannot race the cookie rotation.
let refreshPromise = null
const attemptRefresh = () => api.post('/auth/refresh')
  .then((res) => {
    const token = res.data?.accessToken
    if (!token) throw new Error('No access token in refresh response')
    // The refresh cookie may now belong to a different account (signed
    // in from another tab). Cached data and unfinished state from the
    // previous account must not survive into the new one.
    const previousId = currentUserId()
    const nextId = tokenUserId(token)
    if (previousId && nextId && previousId !== nextId) {
      clearGetCache()
      clearAllPrivateSessionState()
    }
    localStorage.setItem('pm_token', JSON.stringify(token))
    return token
  })

export const refreshAccessToken = () => {
  if (!refreshPromise) {
    refreshPromise = attemptRefresh()
      .catch(async (err) => {
        // Parallel tabs share one refresh cookie. The loser of a
        // rotation race can be rejected even though the winner just
        // put a fresh cookie in the shared jar; one delayed retry
        // presents that cookie and succeeds. A truly dead session
        // fails the retry too and the caller handles it as before.
        if (err?.response?.status !== 401) throw err
        await new Promise((resolve) => { setTimeout(resolve, 300) })
        return attemptRefresh()
      })
      .finally(() => { refreshPromise = null })
  }
  return refreshPromise
}

// A token that is safe to send now: the stored one, refreshed first
// (single-flight) when it is expired or about to expire.
export const getFreshAccessToken = async () => {
  const token = storedToken()
  if (!token) return null
  const exp = tokenExpiryMs(token)
  if (exp !== null && exp - Date.now() < 30 * 1000) {
    return refreshAccessToken()
  }
  return token
}

api.interceptors.request.use(async (config) => {
  let token = storedToken()
  const isAuthCall = config.url?.includes('/auth/')
  if (token && !isAuthCall) {
    const exp = tokenExpiryMs(token)
    if (exp !== null && exp - Date.now() < 30 * 1000) {
      try {
        token = await refreshAccessToken()
      } catch (refreshErr) {
        // Rejected refresh means the session is really gone; clear it
        // and let the request go out unauthenticated so the normal
        // 401 handling (redirect to login) still applies. A network
        // failure keeps the stored session.
        const status = refreshErr?.response?.status
        if (status === 401 || status === 403) {
          clearGetCache()
          clearAllPrivateSessionState()
          localStorage.removeItem('pm_token')
          localStorage.removeItem('pm_user')
          token = null
        }
      }
    }
  }
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

// Recursive helper to ensure 'id' property is populated from '_id' for any Mongoose objects
const mapMongoIds = (obj) => {
  if (!obj || typeof obj !== 'object') return obj
  if (Array.isArray(obj)) {
    return obj.map(mapMongoIds)
  }
  if (obj._id && !obj.id) {
    obj.id = String(obj._id)
  }
  for (const key in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, key) && obj[key] && typeof obj[key] === 'object') {
      obj[key] = mapMongoIds(obj[key])
    }
  }
  return obj
}

api.interceptors.response.use(
  (response) => {
    // Auto-unwrap the standard { success, data } envelope.
    // Every backend route responds with { success: true, data: <payload> }.
    // Returning response.data.data lets every API function just do:
    //   const res = await api.get(...)   →   res.data === the actual payload
    if (response.data && 'data' in response.data) {
      response.data = mapMongoIds(response.data.data)
    } else if (response.data) {
      response.data = mapMongoIds(response.data)
    }
    return response
  },
  async (error) => {
    const original = error.config
    const isAuthCall = original?.url?.includes('/auth/')
    if (error.response?.status === 401 && original && !original._retried && !isAuthCall) {
      original._retried = true
      try {
        const token = await refreshAccessToken()
        original.headers = { ...original.headers, Authorization: `Bearer ${token}` }
        return api(original)
      } catch (refreshErr) {
        // Only a rejected refresh (401/403) ends the session. A network
        // failure keeps the stored session so the user is not logged out
        // for being offline.
        const status = refreshErr?.response?.status
        if (status === 401 || status === 403) {
          clearSessionAndRedirectToLogin()
        }
      }
    }
    return Promise.reject(error)
  }
)

const cloneResponse = (res) => ({
  ...res,
  data: typeof structuredClone === 'function' ? structuredClone(res.data) : res.data,
})

const rawGet = api.get.bind(api)
api.get = (url, config = {}) => {
  const { forceFresh, ...rest } = config || {}
  const key = getCacheKey(url, rest.params)
  if (forceFresh) {
    getCache.delete(key)
    return rawGet(url, rest)
  }
  const hit = getCache.get(key)
  if (hit && Date.now() - hit.at < GET_TTL_MS) {
    return hit.promise.then(cloneResponse)
  }
  const promise = rawGet(url, rest)
  getCache.set(key, { at: Date.now(), promise })
  // Failures are never cached; the next caller retries for real.
  promise.catch(() => { if (getCache.get(key)?.promise === promise) getCache.delete(key) })
  return promise.then(cloneResponse)
}

for (const method of ['post', 'put', 'patch', 'delete']) {
  const raw = api[method].bind(api)
  api[method] = (...args) => {
    clearGetCache()
    return raw(...args).finally(clearGetCache)
  }
}

export default api
