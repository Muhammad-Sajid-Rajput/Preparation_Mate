const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const {
  isValidPassword, hashPassword, verifyPassword,
  digestToken, tokenMatchesDigest, classifyRefreshToken,
  redactSensitiveUrl,
} = require('../utils/credentials')

test('refresh digest distinguishes tokens sharing the first 72 bytes', () => {
  // The old bcrypt storage compared only the first 72 bytes, so these two
  // tokens (identical prefix, different suffix) were interchangeable.
  const prefix = 'a'.repeat(100)
  const tokenA = `${prefix}.first-suffix`
  const tokenB = `${prefix}.second-suffix`
  const digestA = digestToken(tokenA)
  assert.match(digestA, /^[0-9a-f]{64}$/)
  assert.strictEqual(tokenMatchesDigest(tokenA, digestA), true)
  assert.strictEqual(tokenMatchesDigest(tokenB, digestA), false)
})

test('rotation classification: current, reuse, invalid, legacy bcrypt', () => {
  const current = 'current-refresh-token'
  const rotatedOut = 'rotated-out-refresh-token'
  const currentDigest = digestToken(current)
  const prevDigest = digestToken(rotatedOut)
  assert.strictEqual(classifyRefreshToken(current, currentDigest, prevDigest), 'current')
  assert.strictEqual(classifyRefreshToken(rotatedOut, currentDigest, prevDigest), 'reuse')
  assert.strictEqual(classifyRefreshToken('unknown', currentDigest, prevDigest), 'invalid')
  // Migration clean break: a stored bcrypt hash never matches a digest.
  const legacyBcrypt = '$2b$10$' + 'A'.repeat(53)
  assert.strictEqual(classifyRefreshToken(current, legacyBcrypt, undefined), 'invalid')
  assert.strictEqual(tokenMatchesDigest(current, undefined), false)
  assert.strictEqual(tokenMatchesDigest('', currentDigest), false)
  assert.strictEqual(tokenMatchesDigest(null, currentDigest), false)
})

test('password policy rejects weak, non-string, and over-72-byte passwords', () => {
  assert.strictEqual(isValidPassword('Str0ng!pass'), true)
  assert.strictEqual(isValidPassword('short1!A'), true)
  assert.strictEqual(isValidPassword('a'), false)
  assert.strictEqual(isValidPassword('alllowercase1!'), false)
  assert.strictEqual(isValidPassword('ALLUPPER1!'), false)
  assert.strictEqual(isValidPassword('NoNumber!abc'), false)
  assert.strictEqual(isValidPassword('NoSpecial123'), false)
  assert.strictEqual(isValidPassword(12345678), false)
  assert.strictEqual(isValidPassword(null), false)
  assert.strictEqual(isValidPassword(undefined), false)
  // Exactly 72 bytes is allowed, 73 is not: no silent bcrypt truncation.
  const base = 'Aa1!'
  assert.strictEqual(isValidPassword(base + 'x'.repeat(68)), true)
  assert.strictEqual(isValidPassword(base + 'x'.repeat(69)), false)
  // Multibyte characters count by bytes, not characters.
  assert.strictEqual(isValidPassword(base + 'é'.repeat(34)), true)
  assert.strictEqual(isValidPassword(base + 'é'.repeat(35)), false)
})

test('hash and verify round-trip, wrong and oversized candidates fail', async () => {
  const hash = await hashPassword('Str0ng!pass')
  assert.strictEqual(await verifyPassword('Str0ng!pass', hash), true)
  assert.strictEqual(await verifyPassword('Str0ng!pasx', hash), false)
  assert.strictEqual(await verifyPassword('', hash), false)
  assert.strictEqual(await verifyPassword(null, hash), false)
  assert.strictEqual(await verifyPassword('x'.repeat(2000), hash), false)
  assert.strictEqual(await verifyPassword('Str0ng!pass', 'not-a-hash'), false)
})

test('access-log URL redaction hides reset tokens only', () => {
  assert.strictEqual(
    redactSensitiveUrl('/api/auth/validate-reset-token?token=abc123'),
    '/api/auth/validate-reset-token?token=[redacted]')
  assert.strictEqual(
    redactSensitiveUrl('/api/notes?page=2&token=abc&limit=10'),
    '/api/notes?page=2&token=[redacted]&limit=10')
  assert.strictEqual(redactSensitiveUrl('/api/notes?page=2'), '/api/notes?page=2')
  assert.strictEqual(redactSensitiveUrl('/api/health'), '/api/health')
})

test('routes wire digest storage, policy, limiters, and validators', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8')
  const auth = read('routes/auth.js')
  assert.ok(!auth.includes('bcrypt.hash(refreshToken'), 'no bcrypt refresh storage')
  assert.ok(!auth.includes('bcrypt.compare(token'), 'no bcrypt refresh compare')
  assert.ok(read('utils/session.js').includes('digestToken(refreshToken)'), 'session helper stores refresh digest')
  assert.ok(auth.includes('issueSession(res,'), 'login and verify issue sessions via helper')
  assert.ok(auth.includes('classifyRefreshToken'))
  assert.ok(auth.includes("router.post('/validate-reset-token', resetTokenLimiter"))
  assert.ok(auth.includes("router.post('/reset-password', resetTokenLimiter"))
  assert.ok(auth.includes('used_at: null'), 'atomic reset-token claim')

  const users = read('routes/users.js')
  assert.ok(users.includes("router.patch('/me/password', passwordChangeLimiter"))
  assert.ok(users.includes('isValidPassword(newPassword)'))
  assert.ok(users.includes('runValidators: true'))

  const admin = read('routes/admin.js')
  assert.ok(admin.includes('runValidators: true'))
  assert.ok(admin.includes('-prevRefreshTokenHash -tokenVersion'))
  assert.ok(admin.includes("res.status(404)"))

  const app = read('app.js')
  assert.ok(app.includes('redactSensitiveUrl'))
})
