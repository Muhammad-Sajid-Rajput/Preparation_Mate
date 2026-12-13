const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { Readable } = require('node:stream')

// Stub the User model so quotaGuard.refund can run without a database;
// record every update to prove a rejected upload refunds exactly once.
const userUpdates = []
const userStub = {
  findOneAndUpdate: async (filter, update) => {
    userUpdates.push({ filter, update })
    return { _id: 'u1', usageStats: {} }
  },
}
const origLoad = Module._load
Module._load = function (request, ...rest) {
  if (request.endsWith('models/User')) return userStub
  return origLoad.call(this, request, ...rest)
}

const pdfParser = require('../utils/pdfParser')
const { validateUpload, rejectOversizeUpload, ALLOWED_MAPPING } =
  require('../middleware/uploadValidation')
const { makeLimiter, readLimiter, writeLimiter, ipKey, userOrIpKey, verifiedUserOrIpKey } = require('../middleware/rateLimiter')
const errorHandler = require('../middleware/errorHandler')

const mockRes = (resolve) => ({
  statusCode: null,
  setHeader() {},
  set() {},
  getHeader() {},
  status(code) { this.statusCode = code; return this },
  json(body) { resolve({ status: this.statusCode, body }); return this },
  send(body) { resolve({ status: this.statusCode, body }); return this },
})

// Drive multer with a real multipart body built by hand.
function runUpload(type, { filename = 'notes.pdf', contentType = 'application/pdf', data, fields = {} }) {
  const boundary = '----pmtestboundary'
  const parts = []
  for (const [name, value] of Object.entries(fields)) {
    parts.push(Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`))
  }
  parts.push(Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
    `Content-Type: ${contentType}\r\n\r\n`))
  parts.push(Buffer.isBuffer(data) ? data : Buffer.from(data))
  parts.push(Buffer.from(`\r\n--${boundary}--\r\n`))
  const body = Buffer.concat(parts)

  const req = Readable.from([body])
  req.headers = {
    'content-type': `multipart/form-data; boundary=${boundary}`,
    'content-length': String(body.length),
  }
  req.user = { _id: 'u1' }
  // Simulate the unit quotaGuard reserved before multer ran.
  req.quotaReservation = { type: 'pdf', dayStart: new Date(), refunded: false }

  return new Promise((resolve) => {
    const res = mockRes((out) => resolve({ ...out, req }))
    validateUpload(type)(req, res, (err) => resolve({ next: true, err, req }))
  })
}

test('pdf magic bytes: header near start required, extension not trusted', async () => {
  assert.strictEqual(pdfParser.hasPdfMagic(Buffer.from('%PDF-1.7\nrest')), true)
  assert.strictEqual(pdfParser.hasPdfMagic(Buffer.from('junk%PDF-1.4')), true)
  assert.strictEqual(pdfParser.hasPdfMagic(Buffer.from('MZ\x90\x00 executable')), false)
  assert.strictEqual(pdfParser.hasPdfMagic(Buffer.alloc(0)), false)
  assert.strictEqual(pdfParser.hasPdfMagic('not a buffer'), false)
  // Header buried past the scan window does not count.
  assert.strictEqual(
    pdfParser.hasPdfMagic(Buffer.concat([Buffer.alloc(2048, 0x20), Buffer.from('%PDF-')])), false)

  await assert.rejects(
    () => pdfParser.extractText(Buffer.from('plain text renamed to .pdf')),
    (err) => err.statusCode === 400 && err.refundQuota === true && /not a valid PDF/.test(err.message))
})

test('upload middleware rejects a fake PDF and refunds the reserved unit once', async () => {
  userUpdates.length = 0
  const out = await runUpload('pdf', { data: 'definitely not a pdf' })
  assert.strictEqual(out.status, 400)
  assert.match(out.body.error, /not a valid PDF/)
  assert.strictEqual(out.req.quotaReservation.refunded, true)
  assert.strictEqual(userUpdates.length, 1)
  assert.deepStrictEqual(userUpdates[0].update, { $inc: { 'usageStats.pdfCount': -1 } })
})

test('upload middleware accepts real PDF bytes and keeps the reservation', async () => {
  userUpdates.length = 0
  const out = await runUpload('pdf', {
    data: '%PDF-1.7\nfake body, real header',
    fields: { title: 'Chapter 1' },
  })
  assert.strictEqual(out.next, true)
  assert.strictEqual(out.req.file.originalname, 'notes.pdf')
  assert.strictEqual(out.req.body.title, 'Chapter 1')
  assert.strictEqual(out.req.quotaReservation.refunded, false)
  assert.strictEqual(userUpdates.length, 0)
})

test('oversize file is a 413 with the limit named, and refunds', async () => {
  userUpdates.length = 0
  const data = Buffer.concat([
    Buffer.from('%PDF-1.7\n'),
    Buffer.alloc(ALLOWED_MAPPING.resume.maxSize + 1, 0x61),
  ])
  const out = await runUpload('resume', { filename: 'cv.pdf', data })
  assert.strictEqual(out.status, 413)
  assert.match(out.body.error, /Maximum size is 5 MB/)
  assert.strictEqual(userUpdates.length, 1)
})

test('declared-size and content-type prechecks run before quota and multer', () => {
  const run = (headers) => {
    let outcome = 'next'
    const res = {
      status(code) { this.code = code; return this },
      json(body) { outcome = { code: this.code, body }; return this },
    }
    rejectOversizeUpload('resume')({ headers }, res, () => { outcome = 'next' })
    return outcome
  }
  assert.strictEqual(run({
    'content-type': 'multipart/form-data; boundary=x', 'content-length': '1000',
  }), 'next')
  const big = run({
    'content-type': 'multipart/form-data; boundary=x',
    'content-length': String(6 * 1024 * 1024),
  })
  assert.strictEqual(big.code, 413)
  assert.match(big.body.error, /Maximum size is 5 MB/)
  const notMultipart = run({ 'content-type': 'application/json', 'content-length': '10' })
  assert.strictEqual(notMultipart.code, 400)
  // Chunked upload with no declared length still proceeds to multer.
  assert.strictEqual(run({ 'content-type': 'multipart/form-data; boundary=x' }), 'next')
})

test('pdf parse caps: bytes, pages, extracted text, and timeout', async () => {
  const header = Buffer.from('%PDF-1.7\n')
  const okParse = async () => ({ text: 'hello', numpages: 3 })
  assert.deepStrictEqual(await pdfParser.extractText(header, {}, okParse),
    { text: 'hello', pageCount: 3 })

  await assert.rejects(
    () => pdfParser.extractText(header, { maxBytes: 4 }, okParse),
    (err) => err.statusCode === 413 && err.refundQuota === true)

  // Page cap is enforced from the count, and the parser is told to stop
  // rendering just past the cap instead of extracting every page.
  let seenOptions
  await assert.rejects(
    () => pdfParser.extractText(header, { maxPages: 20 }, async (_buf, opts) => {
      seenOptions = opts
      return { text: 'x', numpages: 500 }
    }),
    (err) => err.statusCode === 413 && /500 pages, over the 20 page limit/.test(err.message))
  assert.strictEqual(seenOptions.max, 21)

  await assert.rejects(
    () => pdfParser.extractText(header, { maxTextChars: 10 },
      async () => ({ text: 'x'.repeat(11), numpages: 1 })),
    (err) => err.statusCode === 413 && err.refundQuota === true)

  await assert.rejects(
    () => pdfParser.extractText(header, { timeoutMs: 20 },
      () => new Promise(() => {})),
    (err) => err.statusCode === 400 && /took too long/.test(err.message))

  await assert.rejects(
    () => pdfParser.extractText(header, {}, async () => { throw new Error('corrupt') }),
    (err) => err.statusCode === 400 && /Could not read this PDF/.test(err.message))
})

test('limiter returns 429 past the ceiling and keys by account first', async () => {
  const limiter = makeLimiter({
    windowMs: 60 * 1000, max: 2, message: 'slow down', keyByUser: true,
  })
  const hit = (req) => new Promise((resolve) => {
    const res = mockRes((out) => resolve(out))
    limiter(req, res, () => resolve({ next: true }))
  })
  const alice = { ip: '1.2.3.4', headers: {}, user: { _id: 'alice' } }
  assert.strictEqual((await hit(alice)).next, true)
  assert.strictEqual((await hit({ ...alice, ip: '9.9.9.9' })).next, true) // same account
  const blocked = await hit(alice)
  assert.strictEqual(blocked.status, 429)
  assert.strictEqual(blocked.body.error, 'slow down')
  // A different account on the same IP is unaffected.
  assert.strictEqual((await hit({ ip: '1.2.3.4', headers: {}, user: { _id: 'bob' } })).next, true)

  assert.strictEqual(userOrIpKey({ user: { _id: 'x' }, ip: '1.1.1.1' }), 'user:x')
  assert.strictEqual(ipKey({ ip: '::ffff:1.2.3.4' }), 'ip:1.2.3.4')
  assert.strictEqual(ipKey({ ip: '2001:db8:1:2:3:4:5:6' }), 'ip:2001:db8:1:2::/64')
})

test('read limiter exempts health checks and ignores writes; write limiter ignores reads', async () => {
  const hit = (limiter, req) => new Promise((resolve) => {
    const res = mockRes((out) => resolve(out))
    limiter(req, res, () => resolve({ next: true }))
  })
  for (let i = 0; i < 5; i++) {
    assert.strictEqual((await hit(readLimiter, { ip: '5.5.5.5', headers: {}, path: '/health', method: 'GET' })).next, true)
  }
  assert.strictEqual((await hit(readLimiter, { ip: '5.5.5.5', headers: {}, path: '/notes', method: 'POST' })).next, true)
  assert.strictEqual((await hit(writeLimiter, { ip: '5.5.5.5', headers: {}, path: '/notes', method: 'GET' })).next, true)
  // Unverified/absent token buckets by IP, never by a forged claim.
  assert.strictEqual(verifiedUserOrIpKey({ ip: '1.2.3.4', headers: { authorization: 'Bearer forged' } }), 'ip:1.2.3.4')
})

test('oversize JSON body maps to 413, not a masked 500', async () => {
  const out = await new Promise((resolve) => {
    const res = mockRes(resolve)
    errorHandler(
      Object.assign(new Error('request entity too large'), { type: 'entity.too.large' }),
      { path: '/api/chat/message' }, res, () => {})
  })
  assert.strictEqual(out.status, 413)
  assert.strictEqual(out.body.error, 'Request body too large')
})

test('limiter and upload wiring is mounted on every route that needs it', () => {
  const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8')
  const app = read('app.js')
  assert.match(app, /app\.use\('\/api', standard\)/)
  assert.match(app, /express\.json\(\{ limit: '100kb' \}\)/)
  assert.ok(!app.includes('10mb'), 'old 10MB JSON limit gone')

  assert.match(read('routes/auth.js'), /router\.post\('\/refresh', requireTrustedOrigin, refreshLimiter,/)
  assert.match(read('routes/auth.js'), /router\.post\('\/logout', requireTrustedOrigin, logoutLimiter,/)
  assert.match(read('routes/chat.js'), /router\.post\('\/message', chatLimiter,/)
  assert.match(read('routes/quizzes.js'), /router\.post\('\/generate', aiRoutes,/)
  assert.match(read('routes/quizzes.js'), /router\.post\('\/submit\/:id', quizSubmitLimiter,/)
  assert.match(read('routes/interview.js'), /router\.post\('\/setup', aiRoutes,/)
  assert.match(read('routes/interview.js'), /router\.post\('\/evaluate', aiRoutes,/)
  assert.match(read('routes/planner.js'), /router\.post\('\/plan', aiRoutes,/)
  // Uploads: limiter and size precheck and quota all before multer.
  for (const [file, type] of [['routes/notes.js', 'pdf'], ['routes/resume.js', 'resume']]) {
    const src = read(file)
    const order = ['uploadLimiter', `rejectOversizeUpload('${type}')`, 'quotaGuard(',
      `validateUpload('${type}')`].map((s) => src.indexOf(s, src.indexOf('router.post')))
    assert.ok(order.every((i) => i > -1), file)
    assert.deepStrictEqual(order, [...order].sort((a, b) => a - b), `${file} order`)
  }
  // Resume parsing uses the tighter caps.
  assert.match(read('services/resumeService.js'), /maxPages: 20, maxTextChars: 50000/)
})
