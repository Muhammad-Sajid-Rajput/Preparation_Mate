import api from './axiosInstance'
import { APP_CONFIG } from '../config/app.config'

export const getQuizHistory = async (page = 1, limit = 50) => {
  const res = await api.get('/quizzes/history', { params: { page, limit } })
  return res.data
}

// Every result, paging past the backend default cap of 50, for stats/export.
export const getAllQuizHistory = async () => {
  const all = []
  const seen = new Set()
  for (let page = 1; ; page += 1) {
    const batch = await getQuizHistory(page, 100)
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
export const generateQuiz = async (data) => {
  const res = await api.post('/quizzes/generate', data, { timeout: APP_CONFIG.apiTimeouts.aiGenerate })
  return res.data
}
export const submitQuiz = async (id, answers) => {
  const res = await api.post(`/quizzes/submit/${id}`, { answers })
  return res.data
}
