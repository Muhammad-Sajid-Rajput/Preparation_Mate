import axios from 'axios'
import { APP_CONFIG } from '../config/app.config'

const api = axios.create({
  baseURL:  APP_CONFIG.apiBaseUrl,
  timeout:  APP_CONFIG.apiTimeout,
  headers:  { 'Content-Type': 'application/json' },
  withCredentials: true, // send the httpOnly refresh cookie
})

api.interceptors.request.use((config) => {
  try {
    const raw = localStorage.getItem('pm_token')
    const token = raw ? JSON.parse(raw) : null
    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    }
  } catch { /* malformed stored token: send request without it */ }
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

let refreshPromise = null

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
        const token = await refreshPromise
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

export default api
