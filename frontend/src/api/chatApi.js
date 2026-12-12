import api from './axiosInstance'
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
const readToken = () => {
  try {
    const raw = localStorage.getItem('pm_token')
    return raw ? JSON.parse(raw) : ''
  } catch {
    return localStorage.getItem('pm_token') || ''
  }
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
  // Returns a Response with ReadableStream for SSE.
  // On 401, refresh once (rotating the refresh cookie) and retry.
  let response = await postMessage(sessionId, text, noteId, readToken(), signal)
  if (response.status === 401) {
    try {
      const res = await api.post('/auth/refresh')
      const token = res.data?.accessToken
      if (token) {
        localStorage.setItem('pm_token', JSON.stringify(token))
        response = await postMessage(sessionId, text, noteId, token, signal)
      }
    } catch (refreshErr) {
      const status = refreshErr?.response?.status
      if (status === 401 || status === 403) {
        localStorage.removeItem('pm_token')
        localStorage.removeItem('pm_user')
        window.location.href = '/login'
      }
    }
  }
  return response
}
