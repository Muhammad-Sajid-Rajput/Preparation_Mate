const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

// Chunk 6 (deep scan P1 7 + P2 auth/session): frontend privacy.
// User-scoped GET cache and unfinished state, clear on logout and
// account switch, cross-tab auth sync, chat refresh through the
// single-flight, return destination after forced login, parallel-tab
// refresh loser, cookie maxAge aligned with refresh expiry.

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', '..', rel), 'utf8')
const frontendModule = (rel) =>
  import(pathToFileURL(path.join(__dirname, '..', '..', rel)).href)

// Minimal Storage stub. Object.keys(storage) must enumerate stored
// keys, as sessionState relies on it, so keys are mirrored through a
// Proxy ownKeys trap.
const makeStorage = () => {
  const map = new Map()
  const store = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    keys: () => [...map.keys()],
  }
  store.storage = new Proxy({}, {
    get: (target, prop) => store[prop] ?? target[prop],
    ownKeys: () => store.keys(),
    getOwnPropertyDescriptor: (target, prop) =>
      (store.keys().includes(prop) ? { enumerable: true, configurable: true } : undefined),
  })
  return store
}

test('session state is user-scoped, legacy keys purged, clear-all wipes private state', async () => {
  const local = makeStorage()
  const session = makeStorage()
  global.localStorage = local.storage
  global.sessionStorage = session.storage
  try {
    const auth = await frontendModule('frontend/src/utils/authSession.js')
    const state = await frontendModule('frontend/src/utils/sessionState.js')

    const signInAs = (id) => {
      local.setItem('pm_user', JSON.stringify({ _id: id }))
      local.setItem('pm_token', JSON.stringify('header.payload.signature'))
    }

    // Signed out: nothing private is persisted or read.
    state.saveSessionState('pm_quiz_taking_q1', { quiz: { id: 'q1' }, answers: { 0: 1 } })
    assert.strictEqual(state.loadSessionState('pm_quiz_taking_q1'), null)
    assert.deepStrictEqual(session.keys(), [])

    signInAs('user-a')
    state.saveSessionState('pm_quiz_taking_q1', { quiz: { id: 'q1' }, answers: { 0: 1 } })
    state.saveSessionState('pm_chat_draft', { text: 'draft from A' })
    assert.deepStrictEqual(
      state.loadSessionState('pm_quiz_taking_q1').answers, { 0: 1 })
    assert.ok(session.keys().every((k) => k.startsWith('pm_u:user-a:')),
      'every persisted key carries the account id')
    assert.strictEqual(state.listSessionState('pm_quiz_taking_').length, 1)
    assert.strictEqual(state.listSessionState('pm_quiz_taking_')[0].id, 'q1')

    // Account switch: B cannot read or list A's unfinished state.
    signInAs('user-b')
    assert.strictEqual(state.loadSessionState('pm_quiz_taking_q1'), null)
    assert.strictEqual(state.loadSessionState('pm_chat_draft'), null)
    assert.deepStrictEqual(state.listSessionState('pm_quiz_taking_'), [])

    // Legacy unscoped entries are unattributable: purged, never read.
    session.setItem('pm_quiz_taking_legacy', JSON.stringify({ quiz: { id: 'legacy' } }))
    assert.strictEqual(state.loadSessionState('pm_quiz_taking_legacy'), null)
    assert.ok(!session.keys().includes('pm_quiz_taking_legacy'))

    // Clear-all (logout / switch) removes every account's private
    // entries plus the pending-registration email, nothing else.
    session.setItem('pm_pending_registration', JSON.stringify({ email: 'a@example.com' }))
    session.setItem('pm_theme', 'dark')
    state.clearAllPrivateSessionState()
    assert.deepStrictEqual(session.keys(), ['pm_theme'])

    assert.strictEqual(auth.currentUserId(), 'user-b')
  } finally {
    delete global.localStorage
    delete global.sessionStorage
  }
})

test('GET cache key and return path are account- and origin-safe', async () => {
  const local = makeStorage()
  global.localStorage = local
  try {
    const auth = await frontendModule('frontend/src/utils/authSession.js')
    assert.notStrictEqual(
      auth.getCacheKey('/notes', {}, 'user-a'),
      auth.getCacheKey('/notes', {}, 'user-b'),
      'same URL for two accounts must not share a cache entry')
    assert.strictEqual(
      auth.getCacheKey('/notes', { page: 1 }, 'user-a'),
      auth.getCacheKey('/notes', { page: 1 }, 'user-a'))

    assert.strictEqual(auth.safeReturnPath('/app/quizzes/abc?x=1'), '/app/quizzes/abc?x=1')
    assert.strictEqual(auth.safeReturnPath('/app'), '/app')
    for (const bad of [
      'https://evil.example/app', '//evil.example', '/\\evil.example',
      '/login', '/apple', '', null, undefined, 42,
    ]) {
      assert.strictEqual(auth.safeReturnPath(bad), null, String(bad))
    }
  } finally {
    delete global.localStorage
  }
})

test('axios: user-scoped cache, single-flight refresh, forced login keeps destination', () => {
  const src = read('frontend/src/api/axiosInstance.js')
  assert.ok(src.includes('const key = getCacheKey(url, rest.params)'),
    'cache key includes the signed-in account')
  assert.ok(src.includes('export const refreshAccessToken'))
  assert.ok(src.includes('export const getFreshAccessToken'))
  assert.ok(src.includes('export const clearSessionAndRedirectToLogin'))
  assert.ok(src.includes('window.location.href = loginUrlWithReturn()'),
    'forced login remembers the current page')
  assert.ok(!src.includes("window.location.href = '/login'"))
  const forced = src.slice(
    src.indexOf('clearSessionAndRedirectToLogin = '),
    src.indexOf('// Access tokens live'))
  assert.ok(forced.includes('clearGetCache()'))
  assert.ok(forced.includes('clearAllPrivateSessionState()'))
  assert.ok(src.includes('previousId !== nextId'),
    'refresh into a different account clears private state')
})

test('chat refresh goes through the shared single-flight only', () => {
  const src = read('frontend/src/api/chatApi.js')
  assert.ok(src.includes('getFreshAccessToken()'), 'proactive refresh before streaming')
  assert.ok(src.includes('refreshAccessToken()'), '401 retry uses the single-flight')
  assert.ok(!src.includes("api.post('/auth/refresh')"), 'no duplicate refresh path')
  assert.ok(!src.includes('localStorage'), 'chat does not manage stored auth itself')
  assert.ok(src.includes('clearSessionAndRedirectToLogin()'))
})

test('AuthContext clears on logout/switch and syncs across tabs', () => {
  const src = read('frontend/src/context/AuthContext.jsx')
  assert.ok(src.includes("window.addEventListener('storage', onStorage)"),
    'cross-tab storage listener')
  assert.ok(src.includes('clearPrivateState()'))
  const logout = src.slice(src.indexOf('const logout'), src.indexOf('const updateUser'))
  assert.ok(logout.includes('clearPrivateState()'), 'logout wipes cache and session state')
  const adopt = src.slice(src.indexOf('const adoptSession'), src.indexOf('const login'))
  assert.ok(adopt.includes('currentUserId() !== userIdOf(sessionUser)'),
    'account switch wipes private state before storing the new identity')
  assert.ok(src.includes('window.location.reload()'),
    'identity change in another tab reloads so no old-account data stays rendered')
  assert.ok(src.includes('loginUrlWithReturn()'),
    'cross-tab logout returns to the current page after signing back in')
})

test('login honours validated return destination; chat draft is user-scoped state', () => {
  const login = read('frontend/src/pages/auth/Login.jsx')
  assert.ok(login.includes("safeReturnPath(new URLSearchParams(location.search).get('from'))"))
  assert.ok(login.includes('safeReturnPath(location.state?.from)'))
  const chat = read('frontend/src/pages/chat/AIAssistant.jsx')
  assert.ok(chat.includes("loadSessionState('pm_chat_draft')"))
  assert.ok(chat.includes("saveSessionState('pm_chat_draft'"))
  assert.ok(chat.includes("clearSessionState('pm_chat_draft')"))
  const history = read('frontend/src/pages/quizzes/QuizHistory.jsx')
  assert.ok(history.includes("listSessionState('pm_quiz_taking_')"),
    'unfinished list only sees this account')
  assert.ok(!history.includes('Object.keys(sessionStorage)'))
})

test('cookie maxAge aligns with JWT_REFRESH_EXPIRES', () => {
  const {
    refreshCookieOptions, refreshCookieMaxAgeMs, parseDurationMs,
  } = require('../config/cookies')
  assert.strictEqual(refreshCookieOptions({}).maxAge, 7 * 24 * 60 * 60 * 1000)
  assert.strictEqual(
    refreshCookieOptions({ JWT_REFRESH_EXPIRES: '12h' }).maxAge, 12 * 60 * 60 * 1000)
  assert.strictEqual(
    refreshCookieOptions({ JWT_REFRESH_EXPIRES: '30m' }).maxAge, 30 * 60 * 1000)
  assert.strictEqual(refreshCookieMaxAgeMs({ JWT_REFRESH_EXPIRES: '1d' }), 24 * 60 * 60 * 1000)
  // Invalid or zero durations fall back; env validation rejects them.
  assert.strictEqual(parseDurationMs('0d'), null)
  assert.strictEqual(parseDurationMs('forever'), null)
  assert.strictEqual(
    refreshCookieOptions({ JWT_REFRESH_EXPIRES: '0d' }).maxAge, 7 * 24 * 60 * 60 * 1000)
  const { validateEnv } = require('../config/env')
  const base = {
    MONGODB_URI: 'mongodb://localhost:27017/test',
    JWT_ACCESS_SECRET: 'a'.repeat(40),
    JWT_REFRESH_SECRET: 'b'.repeat(40),
    CLIENT_URL: 'http://localhost:5173',
    GEMINI_API_KEY_1: 'test',
    GROQ_API_KEY_1: 'test',
  }
  assert.throws(() => validateEnv({ ...base, JWT_REFRESH_EXPIRES: '0d' }), /JWT_REFRESH_EXPIRES/)
})

test('parallel-tab refresh loser keeps the winner cookie and session', () => {
  const { isWithinRefreshGrace, REFRESH_ROTATION_GRACE_MS } = require('../utils/credentials')
  const now = Date.now()
  assert.strictEqual(isWithinRefreshGrace(new Date(now), now), true)
  assert.strictEqual(
    isWithinRefreshGrace(new Date(now - REFRESH_ROTATION_GRACE_MS), now), true)
  assert.strictEqual(
    isWithinRefreshGrace(new Date(now - REFRESH_ROTATION_GRACE_MS - 1), now), false)
  assert.strictEqual(isWithinRefreshGrace(undefined, now), false)
  assert.strictEqual(isWithinRefreshGrace(new Date(now + 60 * 1000), now), false)

  const auth = read('backend/routes/auth.js')
  const refresh = auth.slice(
    auth.indexOf("router.post('/refresh'"), auth.indexOf("router.post('/logout'"))
  assert.ok(refresh.includes('isGraceLoser'), 'grace classification present')
  assert.ok(refresh.includes('prevRefreshTokenRotatedAt: new Date()'),
    'rotation stamps the grace window')
  const loser = refresh.slice(refresh.indexOf('if (!rotated)'))
  assert.ok(!loser.includes('clearCookie'),
    'rotation-claim loser never clears the winner cookie')
  assert.ok(loser.includes('isGraceLoser(fresh)'),
    'loser issuance re-checks grace against fresh state')
  const invalid = refresh.slice(
    refresh.indexOf("classification !== 'current'"), refresh.indexOf('const newRefreshToken'))
  assert.ok(invalid.includes('isWithinRefreshGrace'),
    'stale-token loser inside the window does not clear the cookie')
})

test('logout revokes outstanding access tokens', () => {
  const auth = read('backend/routes/auth.js')
  const logout = auth.slice(
    auth.indexOf("router.post('/logout'"), auth.indexOf("router.post('/forgot-password'"))
  assert.ok(logout.includes('$inc: { tokenVersion: 1 }'),
    'logout bumps tokenVersion so access tokens die immediately')
  assert.ok(logout.includes("classification === 'current' || classification === 'reuse'"),
    'only a token matching the stored session revokes')
  const model = read('backend/models/User.js')
  assert.ok(model.includes('prevRefreshTokenRotatedAt'))
  const session = read('backend/utils/session.js')
  assert.ok(session.includes('delete payload.prevRefreshTokenRotatedAt'),
    'rotation timestamp never reaches the client')
})
