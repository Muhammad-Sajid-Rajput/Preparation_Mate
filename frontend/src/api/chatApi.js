import api, {
  refreshAccessToken, getFreshAccessToken, clearSessionAndRedirectToLogin,
} from './axiosInstance'
import { APP_CONFIG } from '../config/app.config'

export const getSessions = async (noteId = null) => {
  const url = noteId ? `/chat/sessions?noteId=${noteId}` : '/chat/sessions?noteId=null'
  const res = await api.get(url)
  return res.data
}
export const getSession = async (id) => {
  const res = await api.get(`/chat/sessions/${id}`)
  return res.data
}
export const createSession = async (noteId = null) => {
  const res = await api.post('/chat/sessions', { noteId })
  return res.data
}
export const deleteSession = async (id) => {
  const res = await api.delete(`/chat/sessions/${id}`)
  return res.data
}

const postMessage = (sessionId, text, noteId, token, signal) => fetch(`${APP_CONFIG.apiBaseUrl}/chat/message`, {
  signal,
  method: 'POST',
  credentials: 'include',
  headers: {
    'Content-Type':  'application/json',
    'Authorization': `Bearer ${token}`,
  },
  body: JSON.stringify({ sessionId, text, noteId }),
})

export const sendMessage = async (sessionId, text, noteId, signal) => {
  // Returns a Response with ReadableStream for SSE. Token refresh goes
  // through the shared single-flight in axiosInstance, proactively
  // when the token is about to expire and once more on a 401, so chat
  // can never race another caller rotating the refresh cookie.
  let token = null
  try {
    token = await getFreshAccessToken()
  } catch (refreshErr) {
    const status = refreshErr?.response?.status
    if (status === 401 || status === 403) {
      clearSessionAndRedirectToLogin()
      throw refreshErr
    }
    // Network failure: fall through and let the request itself decide.
  }
  let response = await postMessage(sessionId, text, noteId, token || '', signal)
  if (response.status === 401) {
    try {
      const freshToken = await refreshAccessToken()
      response = await postMessage(sessionId, text, noteId, freshToken, signal)
    } catch (refreshErr) {
      const status = refreshErr?.response?.status
      if (status === 401 || status === 403) {
        clearSessionAndRedirectToLogin()
      }
    }
  }
  return response
}
