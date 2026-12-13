import api from './axiosInstance'
import { APP_CONFIG } from '../config/app.config'

export const setupInterview = async (data) => {
  const res = await api.post('/career/interview/setup', data, { timeout: APP_CONFIG.apiTimeouts.aiGenerate })
  return res.data
}
export const evaluateAnswer = async (data) => {
  const res = await api.post('/career/interview/evaluate', data, { timeout: APP_CONFIG.apiTimeouts.aiGenerate })
  return res.data
}
export const analyzeResume = async (formData, onProgress) => {
  const res = await api.post('/career/resume/analyze', formData, {
    timeout: APP_CONFIG.apiTimeouts.resumeAnalyze,
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress: (e) => {
      if (onProgress) {
        onProgress(Math.round((e.loaded * 100) / e.total))
      }
    },
  })
  return res.data
}

export const getInterviewHistory = async (page = 1, limit = 50) => {
  const res = await api.get('/career/interview/history', { params: { page, limit } })
  return res.data
}

export const getResumeHistory = async () => {
  const res = await api.get('/career/resume/history')
  return res.data
}

export const getResumeReview = async (id) => {
  const res = await api.get(`/career/resume/history/${id}`)
  return res.data
}
