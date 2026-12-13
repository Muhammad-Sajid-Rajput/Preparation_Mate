import api from './axiosInstance'

export const exportMyData = async () => {
  const res = await api.get('/users/me/export')
  return res.data
}
export const updateMe = async (data) => {
  const res = await api.patch('/users/me', data)
  return res.data
}
export const deleteMe = async (password) => {
  const res = await api.delete('/users/me', { data: { password } })
  return res.data
}
export const updatePassword = async (data) => {
  const res = await api.patch('/users/me/password', data)
  return res.data
}
