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

const envBase = {
  MONGODB_URI: 'mongodb://localhost:27017/test',
  JWT_ACCESS_SECRET: 'a'.repeat(40),
  JWT_REFRESH_SECRET: 'b'.repeat(40),
  CLIENT_URL: 'http://localhost:5173',
  GEMINI_API_KEY_1: 'test',
  GROQ_API_KEY_1: 'test',
}

const prodServices = {
  CLOUDINARY_CLOUD_NAME: 'c', CLOUDINARY_API_KEY: 'k', CLOUDINARY_API_SECRET: 's',
  EMAIL_HOST: 'smtp.example.com', EMAIL_PORT: '587',
  EMAIL_USER: 'u', EMAIL_PASS: 'p', EMAIL_FROM: 'a@b.c',
}

test('validateEnv rejects the published .env.example JWT placeholders', () => {
  assert.throws(
    () => validateEnv({ ...envBase, JWT_ACCESS_SECRET: 'change_this_access_secret_min_32_chars' }),
    /JWT_ACCESS_SECRET.*placeholder/)
  assert.throws(
    () => validateEnv({ ...envBase, JWT_REFRESH_SECRET: 'change_this_refresh_secret_min_32_chars' }),
    /JWT_REFRESH_SECRET.*placeholder/)
  assert.throws(
    () => validateEnv({ ...envBase, JWT_ACCESS_SECRET: 'your_access_secret_here_0123456789' }),
    /JWT_ACCESS_SECRET.*placeholder/)
})

test('validateEnv rejects identical access and refresh secrets', () => {
  assert.throws(
    () => validateEnv({ ...envBase, JWT_REFRESH_SECRET: envBase.JWT_ACCESS_SECRET }),
    /must be different secrets/)
  assert.strictEqual(validateEnv(envBase), true)
})

test('validateEnv rejects a localhost CLIENT_URL in production only', () => {
  for (const clientUrl of [
    'http://localhost:5173',
    'https://app.localhost',
    'http://127.0.0.1:5173',
    'http://[::1]:5173',
  ]) {
    assert.throws(
      () => validateEnv({
        ...envBase, ...prodServices, NODE_ENV: 'production', CLIENT_URL: clientUrl,
      }),
      /CLIENT_URL.*not localhost/, clientUrl)
  }
  assert.strictEqual(validateEnv({
    ...envBase, ...prodServices, NODE_ENV: 'production',
    CLIENT_URL: 'https://app.example.com',
  }), true)
  // Localhost stays valid for local development.
  assert.strictEqual(validateEnv({ ...envBase, NODE_ENV: 'development' }), true)
})

test('validateEnv rejects invalid NODE_ENV values', () => {
  for (const nodeEnv of ['prodution', 'prod', 'staging', 'Production', ' production']) {
    assert.throws(
      () => validateEnv({ ...envBase, NODE_ENV: nodeEnv }),
      /NODE_ENV \(must be development, test, or production/, nodeEnv)
  }
  for (const nodeEnv of [undefined, '', 'development', 'test']) {
    assert.strictEqual(validateEnv({ ...envBase, NODE_ENV: nodeEnv }), true)
  }
})
