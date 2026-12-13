import React, { createContext, useState, useEffect, useCallback } from 'react'
import { useLocalStorage } from '../hooks/useLocalStorage'
import * as authApi from '../api/authApi'
import { handleApiError } from '../utils/handleApiError'

export const AuthContext = createContext(null)

export const AuthProvider = ({ children }) => {
  const [token, setToken, removeToken] = useLocalStorage('pm_token', null)
  const [user,  setUser,  removeUser]  = useLocalStorage('pm_user',  null)
  const [isLoading, setIsLoading] = useState(true)
  const [authNotice, setAuthNotice] = useState(null)
  // verifying: session check in flight. authenticated: verified by server.
  // unverified: saved session kept while offline, app still admits the user.
  // unauthenticated: no session, or server said 401 (expired/invalid).
  const [authStatus, setAuthStatus] = useState(() => (token ? 'verifying' : 'unauthenticated'))

  const isAuthenticated = !!token && !!user

  const validateToken = useCallback(async () => {
    if (!token) { setAuthStatus('unauthenticated'); setIsLoading(false); return }
    try {
      const freshUser = await authApi.getMe()
      setUser(freshUser)
      setAuthNotice(null)
      setAuthStatus('authenticated')
    } catch (err) {
      // Only an explicit 401 means the session is gone. Offline or a
      // server error must not log the user out; keep the stored session
      // and offer a retry instead.
      if (err?.response?.status === 401) {
        removeToken()
        removeUser()
        setAuthStatus('unauthenticated')
      } else {
        setAuthStatus('unverified')
        setAuthNotice('Could not verify your session. You may be offline. Your saved session is kept, please retry when your connection is back.')
      }
    } finally {
      setIsLoading(false)
    }
    // Runs once on startup with the stored token; retry reuses the same token.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => { validateToken() }, [validateToken])

  const login = useCallback(async (email, password) => {
    try {
      const { accessToken, user } = await authApi.login(email, password)
      if (!accessToken || !user) throw new Error('Login response was incomplete. Please try again.')
      setToken(accessToken)
      setUser(user)
      setAuthStatus('authenticated')
      setAuthNotice(null)
      return { success: true }
    } catch (err) {
      return { success: false, ...handleApiError(err) }
    }
  }, [])

  const register = useCallback(async (formData) => {
    try {
      const res = await authApi.register(formData)
      // register returns { userId, emailSent } (already unwrapped by
      // authApi): no token is issued until the email is verified.
      return { success: true, data: res }
    } catch (err) {
      return { success: false, ...handleApiError(err) }
    }
  }, [])

  const verifyEmail = useCallback(async (email, otp) => {
    try {
      const res = await authApi.verifyEmail(email, otp)
      // Verification issues a full session (auto-login). Only store it
      // if the payload actually contains one.
      const signedIn = Boolean(res?.accessToken && res?.user)
      if (signedIn) {
        setToken(res.accessToken)
        setUser(res.user)
        setAuthStatus('authenticated')
        setAuthNotice(null)
      }
      return { success: true, message: res?.message, signedIn }
    } catch (err) {
      return { success: false, ...handleApiError(err) }
    }
  }, [])

  const logout = useCallback(async () => {
    try { await authApi.logout() } catch { /* server session already gone */ }  // clear server-side refresh token cookie
    removeToken()
    removeUser()
    setAuthStatus('unauthenticated')
    window.location.href = '/login'
  }, [])

  const updateUser = useCallback((updates) => {
    setUser(prev => ({ ...prev, ...updates }))
  }, [])

  const refreshUser = useCallback(async () => {
    try {
      const freshUser = await authApi.getMe()
      setUser(freshUser)
      return freshUser
    } catch (err) {
      console.error("Failed to refresh user:", err)
    }
  }, [setUser])

  return (
    <AuthContext.Provider value={{
      user,
      setUser,
      token,
      isAuthenticated,
      authStatus,
      isLoading,
      login,
      register,
      verifyEmail,
      logout,
      updateUser,
      refreshUser,
      authNotice,
      retryAuthCheck: validateToken,
    }}>
      {children}
    </AuthContext.Provider>
  )
}
