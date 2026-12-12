const test = require('node:test')
const assert = require('node:assert')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const Module = require('node:module')

process.env.JWT_ACCESS_SECRET = 'test-access-secret'

// Stub User before auth middleware is required.
let stubUser = null
const origLoad = Module._load
Module._load = function (request, ...rest) {
  if (request.endsWith('models/User')) {
    return { findById: () => ({ select: async () => stubUser }) }
  }
  if (request.endsWith('models/ApiUsageLog')) return { create: async () => ({}) }
  return origLoad.call(this, request, ...rest)
}

const jwt = require('jsonwebtoken')
const { verifyToken } = require('../middleware/auth')
const errorHandler = require('../middleware/errorHandler')
const { parsePagination } = require('../utils/pagination')
const { validateEnv } = require('../config/env')

const mockRes = () => {
  const res = { statusCode: null, body: null }
  res.status = (code) => { res.statusCode = code; return res }
  res.json = (body) => { res.body = body; return res }
  return res
}

test('pagination clamps page and limit', () => {
  assert.deepStrictEqual(parsePagination({}), { page: 1, limit: 50, skip: 0 })
  assert.deepStrictEqual(parsePagination({ page: '-3', limit: '9999' }), { page: 1, limit: 100, skip: 0 })
  assert.deepStrictEqual(parsePagination({ page: '3', limit: '20' }), { page: 3, limit: 20, skip: 40 })
  assert.deepStrictEqual(parsePagination({ limit: 'abc' }, 20), { page: 1, limit: 20, skip: 0 })
})

test('error handler never leaks internal messages', async () => {
  const res = mockRes()
  await errorHandler(new Error('db password is hunter2'), { path: '/x' }, res, () => {})
  assert.strictEqual(res.statusCode, 500)
  assert.strictEqual(res.body.error, 'Internal server error')
})

test('error handler maps known error kinds', async () => {
  const cases = [
    [Object.assign(new Error('x'), { name: 'CastError' }), 400],
    [Object.assign(new Error('x'), { name: 'ValidationError' }), 400],
    [Object.assign(new Error('x'), { code: 11000 }), 409],
    [Object.assign(new Error('x'), { name: 'TokenExpiredError' }), 401],
    [Object.assign(new SyntaxError('x'), { type: 'entity.parse.failed' }), 400],
    [Object.assign(new Error('Note not found'), { statusCode: 404 }), 404],
  ]
  for (const [err, expected] of cases) {
    const res = mockRes()
    await errorHandler(err, { path: '/x' }, res, () => {})
    assert.strictEqual(res.statusCode, expected, err.name || err.code)
    assert.strictEqual(res.body.success, false)
  }
})

test('verifyToken rejects missing and malformed tokens with 401', async () => {
  for (const headers of [{}, { authorization: 'Token abc' }, { authorization: 'Bearer not-a-jwt' }]) {
    const res = mockRes()
    let nextCalled = false
    await verifyToken({ headers }, res, () => { nextCalled = true })
    assert.strictEqual(res.statusCode, 401)
    assert.strictEqual(nextCalled, false)
  }
})

test('verifyToken rejects stale tokenVersion, accepts current', async () => {
  stubUser = { _id: 'u1', tokenVersion: 2 }
  const stale = jwt.sign({ _id: 'u1', tv: 1 }, process.env.JWT_ACCESS_SECRET)
  const res1 = mockRes()
  await verifyToken({ headers: { authorization: `Bearer ${stale}` } }, res1, () => {})
  assert.strictEqual(res1.statusCode, 401)

  const fresh = jwt.sign({ _id: 'u1', tv: 2 }, process.env.JWT_ACCESS_SECRET)
  const req = { headers: { authorization: `Bearer ${fresh}` } }
  let nextCalled = false
  await verifyToken(req, mockRes(), () => { nextCalled = true })
  assert.strictEqual(nextCalled, true)
  assert.strictEqual(req.user._id, 'u1')
})

test('admin endpoints are not mounted', () => {
  const app = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'app.js'), 'utf8')
  assert.ok(!app.includes('/api/admin'), 'no admin routes mounted, /api/admin/* falls through to 404')
  assert.ok(!app.includes("routes/admin"), 'admin router not imported')
})

test('env validation rejects malformed JWT expiry', () => {
  const base = {
    MONGODB_URI: 'mongodb://x', JWT_ACCESS_SECRET: 'a', JWT_REFRESH_SECRET: 'b',
    CLIENT_URL: 'http://localhost', GEMINI_API_KEY_1: 'g', GROQ_API_KEY_1: 'q',
  }
  assert.strictEqual(validateEnv({ ...base, JWT_ACCESS_EXPIRES: '15m', JWT_REFRESH_EXPIRES: '7d' }), true)
  assert.throws(() => validateEnv({ ...base, JWT_ACCESS_EXPIRES: 'forever' }), /JWT_ACCESS_EXPIRES/)
  assert.throws(() => validateEnv({}), /MONGODB_URI/)
})

test('frontend handleApiError reads backend error field', async () => {
  const url = pathToFileURL(path.join(__dirname, '../../frontend/src/utils/handleApiError.js'))
  const { handleApiError } = await import(url.href)
  const out = handleApiError({ response: { status: 404, data: { success: false, error: 'Note not found' } } })
  assert.strictEqual(out.message, 'Note not found')
  assert.strictEqual(out.status, 404)
  assert.strictEqual(handleApiError({ request: {} }).code, 'NETWORK_ERROR')
})
