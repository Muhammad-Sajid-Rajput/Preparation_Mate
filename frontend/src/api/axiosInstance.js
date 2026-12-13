import axios from 'axios'
import { APP_CONFIG } from '../config/app.config'

const api = axios.create({
  baseURL:  APP_CONFIG.apiBaseUrl,
  timeout:  APP_CONFIG.apiTimeouts.default,
  headers:  { 'Content-Type': 'application/json' },
  withCredentials: true, // send the httpOnly refresh cookie
})

const storedToken = () => {
  try {
    const raw = localStorage.getItem('pm_token')
    return raw ? JSON.parse(raw) : null
  } catch { return null }
}

// Access tokens live 15 minutes. Sending an expired one guarantees a
// 401 in the console and the server log before the response
// interceptor refreshes and retries, so check the JWT expiry first
// and refresh proactively (single-flight) when it is expired or
// about to expire. Auth calls are excluded: login/register must not
// wait on a refresh, and refresh itself must not recurse.
const tokenExpiryMs = (token) => {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null
  } catch { return null }
}

let refreshPromise = null
const refreshAccessToken = () => {
  if (!refreshPromise) {
    refreshPromise = api.post('/auth/refresh')
      .then((res) => {
        const token = res.data?.accessToken
        if (!token) throw new Error('No access token in refresh response')
        localStorage.setItem('pm_token', JSON.stringify(token))
        return token
      })
      .finally(() => { refreshPromise = null })
  }
  return refreshPromise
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
          localStorage.removeItem('pm_token')
          localStorage.removeItem('pm_user')
          window.location.href = '/login'
        }
      }
    }
    return Promise.reject(error)
  }
)

// --- GET dedupe + short cache -------------------------------------------
// Many components legitimately ask for the same data (AppShell mission
// badge + TodaysMission, AuthContext getMe + Dashboard refreshUser,
// AppShell notes + chat/profile). Without this, every mount, route
// change, StrictMode double-effect and HMR update refetched everything
// and tripped the backend rate limiter (429 flood).
// Identical GETs share one in-flight request and reuse the response for
// 30s. Any mutation clears the whole cache, so post-write reads are
// never stale. Polling/retry callers pass { forceFresh: true }.
const GET_TTL_MS = 30 * 1000
const getCache = new Map() // key -> { at, promise }
export const clearGetCache = () => getCache.clear()

const cloneResponse = (res) => ({
  ...res,
  data: typeof structuredClone === 'function' ? structuredClone(res.data) : res.data,
})

const rawGet = api.get.bind(api)
api.get = (url, config = {}) => {
  const { forceFresh, ...rest } = config || {}
  if (forceFresh) {
    const key = `${url}|${JSON.stringify(rest.params || {})}`
    getCache.delete(key)
    return rawGet(url, rest)
  }
  const key = `${url}|${JSON.stringify(rest.params || {})}`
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
