import api from './axiosInstance'
import { APP_CONFIG } from '../config/app.config'

const getNotes = async (page = 1, limit = 50, options = {}) => {
  const res = await api.get('/notes', { params: { page, limit }, forceFresh: Boolean(options.forceFresh) })
  return res.data
}

// Every note, paging past the backend default cap of 50. Used where a
// partial list would silently corrupt counts, exports, or selectors.
export const getAllNotes = async (options = {}) => {
  const all = []
  const seen = new Set()
  for (let page = 1; ; page += 1) {
    const batch = await getNotes(page, 100, options)
    if (!Array.isArray(batch) || batch.length === 0) break
    for (const item of batch) {
      const id = String(item.id || item._id || '')
      if (id && seen.has(id)) continue
      if (id) seen.add(id)
      all.push(item)
    }
    if (batch.length < 100) break
  }
  return all
}

export const getNoteById = async (id, options = {}) => {
  const res = await api.get(`/notes/${id}`, { forceFresh: Boolean(options.forceFresh) })
  return res.data
}
export const uploadNote = async (formData, onProgress, signal) => {
  const res = await api.post('/notes/upload', formData, {
    signal,
    timeout: APP_CONFIG.apiTimeouts.upload,
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress: (e) => {
      if (onProgress) {
        onProgress(Math.round((e.loaded * 100) / e.total))
      }
    },
  })
  return res.data
}
export const deleteNote = async (id) => {
  const res = await api.delete(`/notes/${id}`)
  return res.data
}

export const reprocessNote = async (id) => {
  const res = await api.post(`/notes/${id}/reprocess`)
  return res.data
}
