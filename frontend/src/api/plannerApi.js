import api from './axiosInstance'
import { APP_CONFIG } from '../config/app.config'

export const getSuggestedTopics = async () => {
  const res = await api.get('/planner/suggested-topics')
  return res.data
}
export const getTodaysMission = async () => {
  const res = await api.get('/planner/mission')
  return res.data
}
export const getReadinessScore = async () => {
  const res = await api.get('/planner/readiness')
  return res.data
}
export const getPlan = async () => {
  const res = await api.get('/planner/plan')
  return res.data
}
export const createPlan = async (data) => {
  const res = await api.post('/planner/plan', data, { timeout: APP_CONFIG.apiTimeouts.aiGenerate })
  return res.data
}
export const recalculatePlan = async () => {
  const res = await api.post('/planner/recalculate', null, { timeout: APP_CONFIG.apiTimeouts.aiGenerate })
  return res.data
}
export const updateTask = async (taskId, completed, confidenceBefore = null, confidenceAfter = null) => {
  const res = await api.patch(`/planner/tasks/${taskId}`, { completed, confidenceBefore, confidenceAfter })
  return res.data
}

export const moveTask = async (taskId, date, today) => {
  const res = await api.patch(`/planner/tasks/${taskId}/move`, { date, today })
  return res.data
}
