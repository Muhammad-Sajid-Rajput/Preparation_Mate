import React, { createContext, useState, useEffect, useCallback, useRef } from 'react'
import { useLocalStorage } from '../hooks/useLocalStorage'
import * as authApi from '../api/authApi'
import { clearGetCache } from '../api/axiosInstance'
import { handleApiError } from '../utils/handleApiError'
import {
  currentUserId, readStoredToken, readStoredUser, tokenUserId,
  userIdOf, loginUrlWithReturn,
} from '../utils/authSession'
import { clearAllPrivateSessionState } from '../utils/sessionState'

export const AuthContext = createContext(null)

// Cached responses and unfinished quiz/interview/resume/chat state
// belong to one account. Whenever the account changes or goes away,
// they are wiped from this tab before the new identity is stored.
const clearPrivateState = () => {
  clearGetCache()
  clearAllPrivateSessionState()
}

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

  // Latest identity for the cross-tab listener, which must compare
  // against current state without re-subscribing on every change.
  const identityRef = useRef({ token, user })
  useEffect(() => { identityRef.current = { token, user } }, [token, user])

  const validateToken = useCallback(async () => {
    if (!token) { setAuthStatus('unauthenticated'); setIsLoading(false); return }
    try {
      const freshUser = await authApi.getMe()
      // The stored session may have been replaced by another account
      // (another tab) while this check was in flight.
      const previousId = userIdOf(user) || tokenUserId(token)
      if (previousId && userIdOf(freshUser) !== previousId) clearPrivateState()
      setUser(freshUser)
      setAuthNotice(null)
      setAuthStatus('authenticated')
    } catch (err) {
      // Only an explicit 401 means the session is gone. Offline or a
      // server error must not log the user out; keep the stored session
      // and offer a retry instead.
      if (err?.response?.status === 401) {
        clearPrivateState()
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

  // Cross-tab auth sync. localStorage is shared, so signing in, out,
  // or switching account in another tab must take effect here too:
  // this tab's cached responses, unfinished state, and rendered pages
  // all belong to the old account. A same-account token rotation
  // (refresh in another tab) only updates the stored token. An
  // identity change wipes private state and reloads/navigates so no
  // in-memory data from the previous account stays on screen.
  useEffect(() => {
    let timer = null
    let mismatchRetries = 0
    const syncFromStorage = () => {
      const storedToken = readStoredToken()
      const storedUser = readStoredUser()
      const storedId = userIdOf(storedUser) || tokenUserId(storedToken)
      const { token: currentToken, user: currentUser } = identityRef.current
      const currentId = userIdOf(currentUser) || tokenUserId(currentToken)

      // Token and user disagree: a login in another tab is mid-write
      // (token stored before user) or the stored session is corrupt.
      // Wait for the pair to settle; the debounce re-reads both.
      if (storedToken && storedUser && tokenUserId(storedToken)
        && tokenUserId(storedToken) !== userIdOf(storedUser)
        && mismatchRetries < 10) {
        mismatchRetries += 1
        timer = setTimeout(syncFromStorage, 150)
        return
      }
      mismatchRetries = 0

      if (storedId === currentId) {
        // Same account: adopt a rotated token or updated profile.
        if (storedToken && storedToken !== currentToken) setToken(storedToken)
        if (storedUser && JSON.stringify(storedUser) !== JSON.stringify(currentUser)) {
          setUser(storedUser)
        }
        return
      }

      clearPrivateState()
      if (!storedId) {
        // Signed out in another tab.
        removeToken()
        removeUser()
        setAuthStatus('unauthenticated')
        if (window.location.pathname.startsWith('/app')) {
          window.location.href = loginUrlWithReturn()
        }
      } else {
        // Signed in or switched account in another tab. Reload so
        // every page refetches as the new account from the same URL.
        if (storedToken) setToken(storedToken)
        if (storedUser) setUser(storedUser)
        window.location.reload()
      }
    }
    const onStorage = (event) => {
      if (event.key !== null && event.key !== 'pm_token' && event.key !== 'pm_user') return
      // Login writes token then user; coalesce the pair into one sync.
      clearTimeout(timer)
      timer = setTimeout(syncFromStorage, 50)
    }
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener('storage', onStorage)
      clearTimeout(timer)
    }
    // setToken/setUser/removeToken/removeUser are stable (useLocalStorage).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Store a freshly issued session. If it belongs to a different
  // account than whatever was here before (including nobody, where
  // any leftover state is unattributable), wipe private state first.
  // Re-signing in as the same account keeps unfinished work.
  const adoptSession = useCallback((accessToken, sessionUser) => {
    if (currentUserId() !== userIdOf(sessionUser)) clearPrivateState()
    setToken(accessToken)
    setUser(sessionUser)
    setAuthStatus('authenticated')
    setAuthNotice(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const login = useCallback(async (email, password) => {
    try {
      const { accessToken, user } = await authApi.login(email, password)
      if (!accessToken || !user) throw new Error('Login response was incomplete. Please try again.')
      adoptSession(accessToken, user)
      return { success: true }
    } catch (err) {
      return { success: false, ...handleApiError(err) }
    }
  }, [adoptSession])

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
      if (signedIn) adoptSession(res.accessToken, res.user)
      return { success: true, message: res?.message, signedIn }
    } catch (err) {
      return { success: false, ...handleApiError(err) }
    }
  }, [adoptSession])

  const logout = useCallback(async () => {
    try { await authApi.logout() } catch { /* server session already gone */ }  // clear server-side refresh token cookie
    clearPrivateState()
    removeToken()
    removeUser()
    setAuthStatus('unauthenticated')
    window.location.href = '/login'
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const updateUser = useCallback((updates) => {
    setUser(prev => ({ ...prev, ...updates }))
  }, [setUser])

  const refreshUser = useCallback(async () => {
    try {
      const freshUser = await authApi.getMe()
      if (currentUserId() && userIdOf(freshUser) !== currentUserId()) clearPrivateState()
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
