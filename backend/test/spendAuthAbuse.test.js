const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const jwt = require('jsonwebtoken')

// Chunk 3 (deep scan P1 4/5/6 + related P2): spend ceiling, auth
// abuse limits, CSRF origin check, JWT pinning, quiz/interview guards.

const {
  assertWithinDailySpendCeiling,
  evaluateSpend,
  parseConfig,
  noteRecordedUsage,
  _resetSpendCeilingStateForTests,
} = require('../services/ai/spendCeiling')
const { validateEnv } = require('../config/env')
const { isTrustedOrigin } = require('../middleware/cookieOrigin')
const {
  loginLimiters, registerLimiters, emailAccountKey,
} = require('../middleware/rateLimiter')
const credentials = require('../utils/credentials')
const quizService = require('../services/quizService')

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8')

test('spend ceiling rejects a zero rate instead of pricing spend at $0', async () => {
  _resetSpendCeilingStateForTests()
  assert.strictEqual(parseConfig({ DAILY_BUDGET_USD: '10', AI_COST_PER_1K_TOKENS_USD: '0' }).ratePer1k, null)
  assert.strictEqual(parseConfig({ DAILY_BUDGET_USD: '0', AI_COST_PER_1K_TOKENS_USD: '1' }).ceilingUsd, null)
  assert.deepStrictEqual(
    evaluateSpend({ ceilingUsd: 10, ratePer1k: 0, recordedTokensToday: 999999 }),
    { enforced: false, reason: 'rate-not-configured' }
  )
  const out = await assertWithinDailySpendCeiling({
    env: { DAILY_BUDGET_USD: '10', AI_COST_PER_1K_TOKENS_USD: '0' },
    aggregate: async () => 999999,
  })
  assert.deepStrictEqual(out, { enforced: false, reason: 'rate-not-configured' })
})

test('parallel spend checks see each other through reservations', async () => {
  _resetSpendCeilingStateForTests()
  const env = { DAILY_BUDGET_USD: '10', AI_COST_PER_1K_TOKENS_USD: '1' }
  // $5 recorded. Each check reserves an estimated 4000 tokens ($4):
  // first sees $5, second sees $5+$4 in flight, third sees $13 and is
  // rejected instead of all three passing against the same total.
  const check = () => assertWithinDailySpendCeiling({
    env, aggregate: async () => 5000, estimatedTokens: 4000,
  })
  const results = await Promise.allSettled([check(), check(), check()])
  assert.strictEqual(results[0].status, 'fulfilled')
  assert.strictEqual(results[1].status, 'fulfilled')
  assert.strictEqual(results[1].value.inflightTokens, 4000)
  assert.strictEqual(results[2].status, 'rejected')
  assert.strictEqual(results[2].reason.code, 'AI_DAILY_SPEND_CEILING')

  // Recording usage releases a reservation; releasing explicitly does too.
  noteRecordedUsage(4000)
  const afterRecord = await check()
  assert.strictEqual(afterRecord.enforced, true)
  afterRecord.release()
  afterRecord.release() // idempotent
  _resetSpendCeilingStateForTests()
})

const envBase = {
  MONGODB_URI: 'mongodb://localhost:27017/test',
  JWT_ACCESS_SECRET: 'a'.repeat(40),
  JWT_REFRESH_SECRET: 'b'.repeat(40),
  CLIENT_URL: 'https://app.example.com',
  GEMINI_API_KEY_1: 'test',
  GROQ_API_KEY_1: 'test',
  NODE_ENV: 'production',
  CLOUDINARY_CLOUD_NAME: 'c', CLOUDINARY_API_KEY: 'k', CLOUDINARY_API_SECRET: 's',
  EMAIL_HOST: 'smtp.example.com', EMAIL_PORT: '587',
  EMAIL_USER: 'u', EMAIL_PASS: 'p', EMAIL_FROM: 'a@b.c',
}

test('production without a spend ceiling warns loudly; zero values are rejected', () => {
  assert.strictEqual(validateEnv(envBase), true)
  assert.ok(
    validateEnv.warnings.some((w) => w.includes('WARNING') && w.includes('spend ceiling is NOT enforced')),
    'loud production warning when ceiling unconfigured'
  )
  assert.strictEqual(validateEnv({
    ...envBase, DAILY_BUDGET_USD: '10', AI_COST_PER_1K_TOKENS_USD: '0.001',
  }), true)
  assert.ok(!validateEnv.warnings.some((w) => w.includes('spend ceiling')),
    'no warning once both values are set')
  assert.throws(
    () => validateEnv({ ...envBase, DAILY_BUDGET_USD: '10', AI_COST_PER_1K_TOKENS_USD: '0' }),
    /AI_COST_PER_1K_TOKENS_USD \(must be a positive number/
  )
  assert.throws(
    () => validateEnv({ ...envBase, DAILY_BUDGET_USD: '0', AI_COST_PER_1K_TOKENS_USD: '1' }),
    /DAILY_BUDGET_USD \(must be a positive number/
  )
})

test('cookie POST origin check trusts only the configured frontend origin', () => {
  const env = { CLIENT_URL: 'https://app.example.com/' }
  const req = (headers) => ({ headers })
  assert.strictEqual(isTrustedOrigin(req({ origin: 'https://app.example.com' }), env), true)
  assert.strictEqual(isTrustedOrigin(req({ origin: 'https://evil.example.com' }), env), false)
  assert.strictEqual(isTrustedOrigin(req({ origin: 'null' }), env), false)
  assert.strictEqual(isTrustedOrigin(req({ referer: 'https://evil.example.com/form' }), env), false)
  assert.strictEqual(isTrustedOrigin(req({ referer: 'https://app.example.com/login' }), env), true)
  // Non-browser clients send neither header; a browser form cannot
  // suppress Origin on a cross-site POST.
  assert.strictEqual(isTrustedOrigin(req({}), env), true)
  // Unusable CLIENT_URL fails closed when an Origin is presented.
  assert.strictEqual(isTrustedOrigin(req({ origin: 'https://app.example.com' }), {}), false)
})

const runLimiter = (mw, req) => new Promise((resolve) => {
  const res = {
    set() {}, setHeader() {},
    status(code) { this.code = code; return this },
    json(body) { resolve({ code: this.code, body }) },
  }
  mw(req, res, (err) => resolve({ next: true, err }))
})
const limiterReq = (email, ip = '1.2.3.4') => ({
  ip, headers: {}, body: { email }, socket: {}, method: 'POST',
  app: { get: () => false },
})

test('per-account auth limiter caps one email across IPs, spares other accounts', async () => {
  const email = 'victim-chunk3@example.com'
  // Account bucket for login is 10 per 15 minutes.
  for (let i = 0; i < 10; i++) {
    const out = await runLimiter(loginLimiters[1], limiterReq(email, `10.0.0.${i}`))
    assert.strictEqual(out.next, true, `attempt ${i + 1}`)
  }
  const blocked = await runLimiter(loginLimiters[1], limiterReq(email, '10.9.9.9'))
  assert.strictEqual(blocked.code, 429)
  // A different account from the same IP has its own bucket.
  const other = await runLimiter(loginLimiters[1], limiterReq('other-chunk3@example.com'))
  assert.strictEqual(other.next, true)
  // Separate buckets per endpoint: register for the same email is fresh.
  const register = await runLimiter(registerLimiters[1], limiterReq(email))
  assert.strictEqual(register.next, true)
  // Account key is a hash of the normalized email, never the email itself.
  const key = emailAccountKey(limiterReq('  Victim-Chunk3@Example.com '))
  assert.match(key, /^acct:[0-9a-f]{32}$/)
  assert.strictEqual(emailAccountKey(limiterReq('not-an-email')), null)
})

test('JWTs pin HS256 and carry iss/aud; legacy tokens still verify', () => {
  const prevAccess = process.env.JWT_ACCESS_SECRET
  process.env.JWT_ACCESS_SECRET = 'c'.repeat(40)
  try {
    const token = credentials.signAccessToken('user1', 3)
    const decoded = credentials.verifyAccessToken(token)
    assert.strictEqual(decoded.iss, credentials.JWT_ISSUER)
    assert.strictEqual(decoded.aud, credentials.JWT_AUDIENCE)
    assert.strictEqual(jwt.decode(token, { complete: true }).header.alg, 'HS256')

    // Algorithm confusion: same secret, different alg, rejected.
    const hs384 = jwt.sign({ _id: 'user1' }, process.env.JWT_ACCESS_SECRET, { algorithm: 'HS384' })
    assert.throws(() => credentials.verifyAccessToken(hs384))
    // Wrong issuer/audience rejected when present.
    const badIss = jwt.sign({ _id: 'user1' }, process.env.JWT_ACCESS_SECRET, { issuer: 'evil' })
    assert.throws(() => credentials.verifyAccessToken(badIss), /issuer/)
    const badAud = jwt.sign({ _id: 'user1' }, process.env.JWT_ACCESS_SECRET, { audience: 'evil' })
    assert.throws(() => credentials.verifyAccessToken(badAud), /audience/)
    // Pre-iss/aud tokens are accepted until expiry, no forced logout.
    const legacy = jwt.sign({ _id: 'user1', tv: 3 }, process.env.JWT_ACCESS_SECRET)
    assert.strictEqual(credentials.verifyAccessToken(legacy)._id, 'user1')
  } finally {
    if (prevAccess === undefined) delete process.env.JWT_ACCESS_SECRET
    else process.env.JWT_ACCESS_SECRET = prevAccess
  }
})

test('quiz generate rejects non-string type/difficulty as refundable 400', () => {
  for (const bad of [{ type: {} }, { type: ['mixed'] }, { difficulty: [] }, { difficulty: 3 }, { count: {} }, { topics: 'x' }]) {
    assert.throws(
      () => quizService.validateGenerateInput(bad),
      (err) => err.statusCode === 400 && err.refundQuota === true,
      JSON.stringify(bad)
    )
  }
  assert.deepStrictEqual(
    quizService.validateGenerateInput({ count: 5, difficulty: 'HARD', type: 'true-false', topics: [' a ', 1] }),
    { count: 5, difficulty: 'hard', topics: ['a'], type: 'true_false' }
  )
  // Route validation runs ahead of quota reservation.
  const quizzes = read('routes/quizzes.js')
  const routeLine = quizzes.slice(quizzes.indexOf("router.post('/generate'"))
  assert.ok(routeLine.indexOf('validateGenerate') < routeLine.indexOf("quotaGuard('quiz')"))
})

test('chunk 3 wiring: anonymized usage, OTP persistence, reset invalidation, origin, limiters', () => {
  const account = read('services/accountService.js')
  assert.ok(account.includes('ApiUsageLog.updateMany({ userId }, { $set: { userId: null } })'),
    'usage totals survive account deletion anonymized')
  assert.ok(!account.includes('ApiUsageLog.deleteMany'))

  const auth = read('routes/auth.js')
  for (const wiring of [
    "router.post('/register', ...registerLimiters,",
    "router.post('/login', ...loginLimiters,",
    "router.post('/resend-otp', ...resendOtpLimiters,",
    "router.post('/forgot-password', ...forgotPasswordLimiters,",
    "router.post('/refresh', requireTrustedOrigin, refreshLimiter,",
    "router.post('/logout', requireTrustedOrigin, logoutLimiter,",
  ]) {
    assert.ok(auth.includes(wiring), wiring)
  }
  // Resend must not reset OTP attempts.
  const resend = auth.slice(auth.indexOf("router.post('/resend-otp'"), auth.indexOf("router.post('/verify-email'"))
  assert.ok(!resend.includes('otpAttempts  = 0') && !resend.includes('otpAttempts = 0'))
  assert.ok(resend.includes('otpAttempts deliberately persists'))
  // Register duplicate is indistinguishable, not a 409.
  assert.ok(!auth.includes('status(409)'), 'no enumeration status on register')
  assert.ok(auth.includes('sendAccountExistsEmail(email)'))
  // Reset reissue invalidates old tokens and caps per account.
  assert.ok(auth.includes('MAX_RESET_TOKENS_PER_ACCOUNT_PER_HOUR'))
  assert.ok(auth.includes('countDocuments({'))
  const forgot = auth.slice(auth.indexOf("router.post('/forgot-password'"), auth.indexOf('validate-reset-token'))
  assert.ok(forgot.includes('PasswordResetToken.updateMany('), 'reissue invalidates old tokens')
  // Reset burn rolls back if the password save fails.
  assert.ok(auth.includes('used_at: claimedAt'))
  assert.ok(auth.includes('{ $set: { used_at: null } }'))

  const users = read('routes/users.js')
  assert.ok(users.includes('delete u.otpExpiresAt'), '/users/me hides otpExpiresAt')
  assert.ok(users.includes('-otpExpiresAt'), 'PATCH /me hides otpExpiresAt')
  assert.ok(users.includes("router.delete('/me', accountDeleteLimiter,"))

  const interview = read('services/interviewService.js')
  assert.ok(interview.includes('evaluatingAt: claimAt'), 'pre-AI claim owned at commit')
  assert.ok(interview.includes('releaseClaim'), 'claim released on AI failure')
})
