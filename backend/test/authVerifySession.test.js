const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const { issueSession, sanitizeUser } = require('../utils/session')

test('issueSession sets refresh cookie, stores digest only, sanitizes payload', async () => {
  const cookies = []
  const res = { cookie: (name, value, opts) => cookies.push({ name, value, opts }) }
  const user = {
    _id: 'u1', role: 'student', tokenVersion: 2, name: 'A',
    passwordHash: 'secret', otpHash: 'otp', otpAttempts: 1,
    save: async function () { this.saved = true },
  }
  const out = await issueSession(res, user, {
    signAccess: (id, role, tv) => `access:${id}:${role}:${tv}`,
    signRefresh: (id, tv) => `refresh:${id}:${tv}`,
    digestToken: (t) => `digest(${t})`,
    cookieOptions: () => ({ httpOnly: true }),
  })
  assert.strictEqual(out.accessToken, 'access:u1:student:2')
  assert.strictEqual(user.refreshTokenHash, 'digest(refresh:u1:2)')
  assert.strictEqual(user.saved, true)
  assert.deepStrictEqual(cookies, [{ name: 'refreshToken', value: 'refresh:u1:2', opts: { httpOnly: true } }])
  assert.strictEqual(out.user.passwordHash, undefined)
  assert.strictEqual(out.user.otpHash, undefined)
  assert.strictEqual(out.user.refreshTokenHash, undefined)
})

test('verify-email route issues a session instead of sending user to login', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'routes', 'auth.js'), 'utf8')
  const verifyBlock = src.slice(src.indexOf("router.post('/verify-email'"), src.indexOf("router.post('/login'"))
  assert.match(verifyBlock, /issueSession\(res, verifiedUser/)
  assert.doesNotMatch(verifyBlock, /Please log in/)
  assert.strictEqual(sanitizeUser({ a: 1, passwordHash: 'x' }).passwordHash, undefined)
})
