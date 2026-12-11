const test = require('node:test')
const assert = require('node:assert')

const {
  refreshCookieOptions,
  clearRefreshCookieOptions,
} = require('../config/cookies')
const { parseTrustProxy, validateEnv } = require('../config/env')

test('refresh cookie defaults: strict in dev, none plus secure in production', () => {
  const dev = refreshCookieOptions({ NODE_ENV: 'development' })
  assert.strictEqual(dev.sameSite, 'strict')
  assert.strictEqual(dev.secure, false)
  assert.strictEqual(dev.httpOnly, true)
  assert.strictEqual(dev.path, '/')

  const prod = refreshCookieOptions({ NODE_ENV: 'production' })
  assert.strictEqual(prod.sameSite, 'none')
  assert.strictEqual(prod.secure, true)
})

test('refresh cookie honours COOKIE_SAMESITE override', () => {
  const sameSiteProd = refreshCookieOptions({
    NODE_ENV: 'production',
    COOKIE_SAMESITE: 'strict',
  })
  assert.strictEqual(sameSiteProd.sameSite, 'strict')
  assert.strictEqual(sameSiteProd.secure, true)

  // Browsers reject sameSite none without secure, even in dev.
  const crossSiteDev = refreshCookieOptions({
    NODE_ENV: 'development',
    COOKIE_SAMESITE: 'None',
  })
  assert.strictEqual(crossSiteDev.sameSite, 'none')
  assert.strictEqual(crossSiteDev.secure, true)

  // Invalid values fall back to the environment default here;
  // validateEnv rejects them at startup.
  const invalid = refreshCookieOptions({
    NODE_ENV: 'production',
    COOKIE_SAMESITE: 'sometimes',
  })
  assert.strictEqual(invalid.sameSite, 'none')
})

test('clear cookie options match set options apart from maxAge', () => {
  for (const env of [
    { NODE_ENV: 'development' },
    { NODE_ENV: 'production' },
    { NODE_ENV: 'production', COOKIE_SAMESITE: 'lax' },
  ]) {
    const { maxAge, ...setOptions } = refreshCookieOptions(env)
    assert.ok(maxAge > 0)
    assert.deepStrictEqual(clearRefreshCookieOptions(env), setOptions)
  }
})

test('parseTrustProxy handles unset, booleans, and hop counts', () => {
  assert.strictEqual(parseTrustProxy(undefined), false)
  assert.strictEqual(parseTrustProxy(''), false)
  assert.strictEqual(parseTrustProxy('false'), false)
  assert.strictEqual(parseTrustProxy('0'), false)
  assert.strictEqual(parseTrustProxy('true'), 1)
  assert.strictEqual(parseTrustProxy('1'), 1)
  assert.strictEqual(parseTrustProxy('2'), 2)
  assert.strictEqual(parseTrustProxy('yes'), null)
  assert.strictEqual(parseTrustProxy('-1'), null)
})

test('validateEnv rejects invalid COOKIE_SAMESITE and TRUST_PROXY', () => {
  const base = {
    MONGODB_URI: 'mongodb://localhost:27017/test',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'b'.repeat(32),
    CLIENT_URL: 'http://localhost:5173',
    GEMINI_API_KEY_1: 'test',
    GROQ_API_KEY_1: 'test',
  }
  assert.strictEqual(
    validateEnv({ ...base, COOKIE_SAMESITE: 'none', TRUST_PROXY: '1' }),
    true
  )
  assert.throws(
    () => validateEnv({ ...base, COOKIE_SAMESITE: 'sometimes' }),
    /COOKIE_SAMESITE/
  )
  assert.throws(
    () => validateEnv({ ...base, TRUST_PROXY: 'yes' }),
    /TRUST_PROXY/
  )
})
