const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { EventEmitter } = require('node:events')

const root = path.join(__dirname, '..', '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

const { createHealthHandler } = require('../utils/health')
const { createEmailVerifier, isEmailConfigured, isResendConfigured, verifyResend } = require('../utils/emailSender')
const { createLogger, redactString } = require('../utils/logger')
const { redactSensitiveUrl } = require('../utils/credentials')
const { publicErrorMessage } = require('../utils/publicError')
const { normalizeClientUrl, validateEnv } = require('../config/env')
const { installProcessHandlers } = require('../utils/processHandlers')
const errorHandler = require('../middleware/errorHandler')
const normalizeBody = require('../middleware/normalizeBody')

// ── Vercel headers and asset-aware SPA fallback ─────────────────────

test('vercel.json: security and cache headers, missing assets are not rewritten', () => {
  const config = JSON.parse(read('frontend/vercel.json'))
  const general = config.headers.find((h) => h.source === '/(.*)')
  const generalKeys = Object.fromEntries(general.headers.map((h) => [h.key, h.value]))
  assert.strictEqual(generalKeys['X-Content-Type-Options'], 'nosniff')
  assert.strictEqual(generalKeys['X-Frame-Options'], 'DENY')
  assert.match(generalKeys['Content-Security-Policy'], /frame-ancestors 'none'/)
  assert.match(generalKeys['Content-Security-Policy'], /object-src 'none'/)
  assert.match(generalKeys['Cache-Control'], /no-cache/)

  const assets = config.headers.find((h) => h.source === '/assets/(.*)')
  assert.match(assets.headers[0].value, /immutable/)
  const sw = config.headers.find((h) => h.source === '/sw.js')
  assert.match(sw.headers.find((h) => h.key === 'Cache-Control').value, /no-cache/)

  // Simulate the rewrite source as a regex, as Vercel applies it.
  const rewrite = config.rewrites[0]
  assert.strictEqual(rewrite.destination, '/index.html')
  const re = new RegExp(`^${rewrite.source}$`)
  for (const spaPath of ['/', '/app/dashboard', '/login', `/app/quizzes/${'a'.repeat(24)}`, '/app/notes/abc123']) {
    assert.ok(re.test(spaPath), `SPA route should rewrite: ${spaPath}`)
  }
  for (const assetPath of ['/assets/index-abc123.js', '/assets/missing.js', '/favicon.svg', '/sw.js', '/manifest.webmanifest', '/api/health', '/files/note.pdf']) {
    assert.ok(!re.test(assetPath), `asset/api path must 404, not rewrite: ${assetPath}`)
  }
})

test('CSP script hash matches the inline theme script in index.html', () => {
  const config = JSON.parse(read('frontend/vercel.json'))
  const csp = config.headers[0].headers.find((h) => h.key === 'Content-Security-Policy').value
  const hashInCsp = csp.match(/'(sha256-[^']+)'/)[1]
  const html = read('frontend/index.html')
  const inline = html.match(/<script>([\s\S]*?)<\/script>/)[1]
  const actual = `sha256-${crypto.createHash('sha256').update(inline).digest('base64')}`
  assert.strictEqual(hashInCsp, actual,
    'inline script changed: update the CSP hash in frontend/vercel.json')
})

test('service worker only caches ok responses; update never reloads mid-quiz', () => {
  const sw = read('frontend/public/sw.js')
  assert.match(sw, /response\.ok && contentType\.includes\('text\/html'\)/)
  assert.match(sw, /pm-shell-v5/)
  const register = read('frontend/src/utils/registerSW.js')
  assert.match(register, /if \(!updateRequested\) return/)
  assert.match(register, /QUIZ_TAKING_PATH/)
  assert.match(register, /registration\.waiting/)
  const shell = read('frontend/src/components/layout/AppShell.jsx')
  assert.match(shell, /swUpdate && !isQuizTaking/)
})

// ── Health depth ────────────────────────────────────────────────────

const fakeRes = () => ({
  statusCode: null,
  body: null,
  status(code) { this.statusCode = code; return this },
  json(body) { this.body = body; return this },
})

test('health: ok when db ping and email verify pass, with uptime/version', async () => {
  const handler = createHealthHandler({
    getDbState: () => 1,
    pingDb: async () => ({ ok: 1 }),
    verifyEmail: async () => ({ status: 'ok', checkedAt: 't', cached: true }),
    version: '1.0.0',
    uptimeSeconds: () => 61.9,
  })
  const res = fakeRes()
  await handler({}, res)
  assert.strictEqual(res.statusCode, 200)
  assert.strictEqual(res.body.status, 'ok')
  assert.strictEqual(res.body.db, 'connected')
  assert.strictEqual(res.body.checks.database.status, 'connected')
  assert.strictEqual(res.body.checks.email.status, 'ok')
  assert.strictEqual(res.body.version, '1.0.0')
  assert.strictEqual(res.body.uptimeSeconds, 61)
})

test('health: email failure is degraded 200, database failure is 503', async () => {
  const emailDown = createHealthHandler({
    getDbState: () => 1,
    pingDb: async () => ({}),
    verifyEmail: async () => ({ status: 'error', checkedAt: 't' }),
    version: '1.0.0',
  })
  const res1 = fakeRes()
  await emailDown({}, res1)
  assert.strictEqual(res1.statusCode, 200)
  assert.strictEqual(res1.body.status, 'degraded')

  const dbDown = createHealthHandler({
    getDbState: () => 0,
    pingDb: async () => ({}),
    verifyEmail: async () => ({ status: 'ok' }),
    version: '1.0.0',
  })
  const res2 = fakeRes()
  await dbDown({}, res2)
  assert.strictEqual(res2.statusCode, 503)
  assert.strictEqual(res2.body.status, 'unhealthy')
  assert.strictEqual(res2.body.db, 'disconnected')
})

test('health: hung db ping and hung email verify time out instead of hanging', async () => {
  const handler = createHealthHandler({
    getDbState: () => 1,
    pingDb: () => new Promise(() => {}),
    verifyEmail: () => new Promise(() => {}),
    version: '1.0.0',
    dbTimeoutMs: 20,
    emailTimeoutMs: 20,
  })
  const res = fakeRes()
  await handler({}, res)
  assert.strictEqual(res.statusCode, 503)
  assert.strictEqual(res.body.checks.database.status, 'error')
  assert.match(res.body.checks.database.error, /timed out/)
  assert.strictEqual(res.body.checks.email.status, 'error')
})

test('email verifier caches, dedupes, times out, and reports unconfigured', async () => {
  let calls = 0
  let now = 1000000
  const verify = createEmailVerifier(async () => { calls += 1 }, { now: () => now })
  assert.strictEqual((await verify()).status, 'ok')
  const cached = await verify()
  assert.strictEqual(cached.cached, true)
  assert.strictEqual(calls, 1)
  now += 6 * 60 * 1000
  await verify()
  assert.strictEqual(calls, 2)

  const failing = createEmailVerifier(async () => { throw new Error('smtp down') }, { now: () => now })
  assert.strictEqual((await failing()).status, 'error')

  const hung = createEmailVerifier(() => new Promise(() => {}), { timeoutMs: 20 })
  assert.strictEqual((await hung()).status, 'error')

  const unconfigured = createEmailVerifier(async () => {}, { isConfigured: () => false })
  assert.strictEqual((await unconfigured()).status, 'not_configured')
})

// ── Structured logging and redaction ────────────────────────────────

test('logger emits one JSON line and redacts secrets in keys and text', () => {
  const lines = []
  const log = createLogger({ sink: (level, line) => lines.push([level, line]) })
  log.error('test_event', {
    message: 'call failed ?api_key=supersecret&x=1 Authorization: Bearer abc.def',
    refreshToken: 'raw-refresh',
    nested: { password: 'hunter2', keep: 'visible' },
    error: new Error('provider said access_token=leaked'),
  })
  assert.strictEqual(lines.length, 1)
  const parsed = JSON.parse(lines[0][1])
  assert.strictEqual(parsed.level, 'error')
  assert.strictEqual(parsed.event, 'test_event')
  assert.ok(parsed.time)
  const raw = lines[0][1]
  for (const secret of ['supersecret', 'abc.def', 'raw-refresh', 'hunter2', 'leaked']) {
    assert.ok(!raw.includes(secret), `secret leaked into log: ${secret}`)
  }
  assert.strictEqual(parsed.nested.keep, 'visible')
  assert.strictEqual(redactString('Bearer xyz'), 'Bearer [redacted]')
})

test('redactSensitiveUrl covers refreshToken, access_token, api_key', () => {
  const url = '/api/x?refreshToken=aaa&access_token=bbb&api_key=ccc&noteId=123&resetToken=ddd'
  const redacted = redactSensitiveUrl(url)
  for (const secret of ['aaa', 'bbb', 'ccc', 'ddd']) {
    assert.ok(!redacted.includes(secret), secret)
  }
  assert.ok(redacted.includes('noteId=123'))
})

test('no unstructured console logging remains in backend runtime code', () => {
  const dirs = ['backend/config', 'backend/jobs', 'backend/middleware', 'backend/routes', 'backend/services', 'backend/utils']
  for (const dir of dirs) {
    const walk = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true })
      .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
    for (const file of walk(dir).filter((f) => f.endsWith('.js'))) {
      assert.ok(!read(file).includes('console.'), `${file} still uses console.*`)
    }
  }
  assert.ok(!read('backend/app.js').includes('console.'))
  assert.ok(!read('backend/server.js').includes('console.'))
})

test('process handlers log structured and invoke fatal shutdown', () => {
  const proc = new EventEmitter()
  proc.exit = () => { throw new Error('exit should not be called directly') }
  const events = []
  const fatals = []
  installProcessHandlers({
    proc,
    onFatal: (kind) => fatals.push(kind),
    log: { error: (event) => events.push(event) },
  })
  proc.emit('unhandledRejection', new Error('boom'))
  proc.emit('uncaughtException', new Error('bang'))
  assert.deepStrictEqual(events, ['unhandled_rejection', 'uncaught_exception'])
  assert.deepStrictEqual(fatals, ['unhandledRejection', 'uncaughtException'])
  assert.match(read('backend/server.js'), /installProcessHandlers/)
})

// ── Error handling: headersSent and provider sanitization ──────────

test('errorHandler closes an already-started response instead of writing JSON', () => {
  let ended = false
  const res = {
    headersSent: true,
    writableEnded: false,
    end() { ended = true },
    status() { throw new Error('must not set status after headers sent') },
    json() { throw new Error('must not write JSON after headers sent') },
  }
  errorHandler(new Error('mid-stream failure'), { method: 'POST', path: '/api/chat/message' }, res, () => {})
  assert.strictEqual(ended, true)
})

test('errorHandler and SSE messages never leak raw provider errors', () => {
  const providerErr = Object.assign(
    new Error('All Gemini models exhausted. Last error: quota for key AIza-secret'),
    { statusCode: 503 })
  const res = fakeRes()
  errorHandler(providerErr, { method: 'POST', path: '/api/quizzes/generate' }, res, () => {})
  assert.strictEqual(res.statusCode, 503)
  assert.strictEqual(res.body.error, 'Internal server error')
  assert.strictEqual(publicErrorMessage(providerErr),
    'Something went wrong. Please try again in a moment.')

  // Allowlisted user-facing 503 keeps its message.
  const ceiling = Object.assign(new Error('Daily AI spend ceiling reached.'),
    { statusCode: 503, code: 'AI_DAILY_SPEND_CEILING' })
  assert.strictEqual(publicErrorMessage(ceiling), 'Daily AI spend ceiling reached.')
  const res2 = fakeRes()
  errorHandler(ceiling, { method: 'POST', path: '/api/chat/message' }, res2, () => {})
  assert.strictEqual(res2.body.error, 'Daily AI spend ceiling reached.')

  // Deliberate sub-500 errors keep their message.
  const bad = Object.assign(new Error('A note must be selected'), { statusCode: 400 })
  assert.strictEqual(publicErrorMessage(bad), 'A note must be selected')

  // SSE paths route through the sanitizer, not err.message.
  assert.ok(!read('backend/services/chatService.js').includes("content: err.message"))
  assert.ok(!read('backend/routes/chat.js').includes('content: err.message'))
})

// ── Bodyless requests and CLIENT_URL normalization ──────────────────

test('normalizeBody turns bodyless and non-object bodies into {}', () => {
  for (const body of [undefined, null, 'text', 42, ['a']]) {
    const req = { body }
    let nextCalled = false
    normalizeBody(req, {}, () => { nextCalled = true })
    assert.deepStrictEqual(req.body, {})
    assert.ok(nextCalled)
  }
  const req = { body: { answers: [1] } }
  normalizeBody(req, {}, () => {})
  assert.deepStrictEqual(req.body, { answers: [1] })
  assert.match(read('backend/app.js'), /app\.use\(normalizeBody\)/)
})

test('normalizeClientUrl strips trailing slash and path; validateEnv warns', () => {
  assert.strictEqual(normalizeClientUrl('https://app.example.com/'), 'https://app.example.com')
  assert.strictEqual(normalizeClientUrl('https://app.example.com///'), 'https://app.example.com')
  assert.strictEqual(normalizeClientUrl(' https://app.example.com/some/path '), 'https://app.example.com')
  assert.strictEqual(normalizeClientUrl('http://localhost:5173'), 'http://localhost:5173')
  assert.strictEqual(normalizeClientUrl(''), '')
  assert.strictEqual(normalizeClientUrl(undefined), '')

  const base = {
    MONGODB_URI: 'mongodb://localhost:27017/test',
    JWT_ACCESS_SECRET: 'a'.repeat(40),
    JWT_REFRESH_SECRET: 'b'.repeat(40),
    GEMINI_API_KEY_1: 'test',
    GROQ_API_KEY_1: 'test',
  }
  assert.strictEqual(validateEnv({ ...base, CLIENT_URL: 'https://app.example.com/' }), true)
  assert.ok(validateEnv.warnings.some((w) => w.includes('CLIENT_URL')),
    'trailing-slash CLIENT_URL should produce a startup warning')
})

// ── Deploy-as-code and package metadata ─────────────────────────────

test('render.yaml: npm ci, health path, one instance, secrets sync:false', () => {
  const yaml = read('render.yaml')
  assert.match(yaml, /buildCommand: npm ci/)
  assert.match(yaml, /startCommand: npm start/)
  assert.match(yaml, /healthCheckPath: \/api\/health/)
  assert.match(yaml, /numInstances: 1/)
  assert.match(yaml, /rootDir: backend/)
  // Every secret-looking key is dashboard-prompted, never a value.
  for (const key of ['MONGODB_URI', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET',
    'GEMINI_API_KEY_1', 'GROQ_API_KEY_1', 'CLOUDINARY_API_SECRET', 'EMAIL_PASS']) {
    const block = yaml.match(new RegExp(`- key: ${key}\\n\\s+(\\w+):`))
    assert.ok(block, `${key} missing from render.yaml`)
    assert.strictEqual(block[1], 'sync', `${key} must be sync: false, not a committed value`)
  }
  // Env names cover .env.example (PORT is set by Render itself).
  const exampleKeys = [...read('backend/.env.example').matchAll(/^#?\s*([A-Z_0-9]+)=/gm)]
    .map((m) => m[1]).filter((k) => k !== 'PORT')
  for (const key of new Set(exampleKeys)) {
    assert.ok(yaml.includes(`- key: ${key}`), `render.yaml missing env var ${key}`)
  }
  assert.ok(yaml.includes('- key: NOTE_PROCESSING_CONCURRENCY'))
})

test('frontend package has a real version and MIT license, lock in sync', () => {
  const pkg = JSON.parse(read('frontend/package.json'))
  assert.strictEqual(pkg.version, '1.0.0')
  assert.strictEqual(pkg.license, 'MIT')
  const lock = JSON.parse(read('frontend/package-lock.json'))
  assert.strictEqual(lock.version, pkg.version)
  assert.strictEqual(lock.packages[''].version, pkg.version)
  assert.strictEqual(JSON.parse(read('backend/package.json')).license, 'MIT')
})


test('email config accepts Resend HTTPS or SMTP, rejects partial config', () => {
  assert.strictEqual(isResendConfigured({ RESEND_API_KEY: 're_x', EMAIL_FROM: 'a@b.dev' }), true)
  assert.strictEqual(isEmailConfigured({ RESEND_API_KEY: 're_x', EMAIL_FROM: 'a@b.dev' }), true)
  assert.strictEqual(isEmailConfigured({ RESEND_API_KEY: 're_x' }), false)
  assert.strictEqual(isEmailConfigured({
    EMAIL_HOST: 'smtp.example.com', EMAIL_PORT: '587',
    EMAIL_USER: 'u', EMAIL_PASS: 'p', EMAIL_FROM: 'a@b.dev',
  }), true)
  assert.strictEqual(isEmailConfigured({ EMAIL_HOST: 'smtp.example.com' }), false)
})

test('verifyResend treats restricted sending key as valid, invalid key as error', async () => {
  const restricted = async () => ({ ok: false, status: 401, json: async () => ({ name: 'restricted_api_key' }) })
  await verifyResend(restricted)
  const invalid = async () => ({ ok: false, status: 401, json: async () => ({ name: 'invalid_api_key' }) })
  await assert.rejects(() => verifyResend(invalid), /HTTP 401/)
  const ok = async () => ({ ok: true, status: 200, json: async () => ({}) })
  await verifyResend(ok)
})


test('PdfPreview teardown uses loadingTask.destroy, never doc.destroy (pdf.js 6)', () => {
  const src = read('frontend/src/components/notes/PdfPreview.jsx')
  assert.ok(!/^\s*(if \(cancelled\) \{ )?doc(Ref\.current)?\.destroy\s*\(/m.test(src),
    'pdf.js 6 removed PDFDocumentProxy.destroy(); calling it crashes unmount')
  assert.match(src, /loadingTask\.destroy\(\)/)
})

test('Heptabase theme: warm paper light, warm charcoal dark, flat cards, paper sidebar', () => {
  const css = read('frontend/src/index.css')
  assert.match(css, /--c-background: 253 252 251;/, 'light background is eggshell paper')
  assert.match(css, /--c-background: 24 23 22;/, 'dark background is warm charcoal, not navy')
  assert.ok(!css.includes('#000926'), 'navy sidebar colour removed')
  const sidebar = read('frontend/src/components/layout/Sidebar.jsx')
  assert.ok(!sidebar.includes('text-white/'), 'sidebar text uses surface tokens, not white on paper')
})

test('Heptabase theme covers every page: no navy, gradients, or coloured shadows in frontend src', () => {
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)])
  const files = walk(path.join(root, 'frontend/src')).filter((f) => /\.(jsx|js|css)$/.test(f))
  assert.ok(files.length > 50, 'sweep actually covers the frontend')
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8')
    assert.ok(!/#000926|#0F52BA|#D6E6F3/i.test(src), `${path.relative(root, f)} still has old navy/blue`)
    assert.ok(!src.includes('bg-gradient') && !src.includes('linear-gradient(rgb(var(--c-primary)'), `${path.relative(root, f)} still has a gradient`)
    assert.ok(!src.includes('shadow-primary'), `${path.relative(root, f)} still has a coloured shadow`)
  }
})

test('no old brand colour or raw palette class anywhere in frontend, manifest, favicon', () => {
  const targets = ['frontend/index.html', 'frontend/public/manifest.webmanifest', 'frontend/public/favicon.svg']
  for (const t of targets) {
    assert.ok(!/#000926|#0F52BA|#070D18/i.test(read(t)), `${t} still has old brand colour`)
  }
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)])
  for (const f of walk(path.join(root, 'frontend/src')).filter((x) => x.endsWith('.jsx'))) {
    const src = fs.readFileSync(f, 'utf8')
    assert.ok(!/\b(bg|text|border|ring)-(red|emerald|amber|green|blue|indigo|violet|purple|sky|cyan|slate|gray)-\d/.test(src),
      `${path.relative(root, f)} uses a raw palette class instead of theme tokens`)
  }
})

test('Heptabase blue is links only: no solid blue buttons or tiles', () => {
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)])
  for (const f of walk(path.join(root, 'frontend/src')).filter((x) => x.endsWith('.jsx'))) {
    const src = fs.readFileSync(f, 'utf8')
    assert.ok(!src.includes('bg-primary'), `${path.relative(root, f)} has a solid blue surface; use bg-action`)
  }
  const css = read('frontend/src/index.css')
  assert.match(css, /--c-action: 46 46 46;/, 'light action colour is graphite')
  assert.match(css, /--c-action: 240 238 232;/, 'dark action colour is paper')
})

test('no blue anywhere: primary token is graphite, no blue hex in frontend or email', () => {
  const css = read('frontend/src/index.css')
  assert.match(css, /--c-primary: 46 46 46;/, 'light primary is graphite, not blue')
  assert.match(css, /--c-primary: 240 238 232;/, 'dark primary is paper, not blue')
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)])
  const files = [...walk(path.join(root, 'frontend/src')), path.join(root, 'frontend/public/favicon.svg'),
    path.join(root, 'backend/utils/emailSender.js')].filter((f) => /\.(jsx|js|css|svg)$/.test(f))
  for (const f of files) {
    assert.ok(!/#1a6fd4|#207dff|26 111 212|88 156 255/i.test(fs.readFileSync(f, 'utf8')),
      `${path.relative(root, f)} still contains blue`)
  }
})

test('logo is the open book with amber bolt everywhere, no bolt icon brand marks', () => {
  const logo = read('frontend/src/components/ui/Logo.jsx')
  assert.match(logo, /#d97706/, 'amber bolt in logo')
  assert.match(read('frontend/public/favicon.svg'), /#d97706/, 'amber bolt in favicon')
  for (const f of ['frontend/src/components/layout/Sidebar.jsx', 'frontend/src/components/layout/Topbar.jsx',
    'frontend/src/pages/landing/Landing.jsx', 'frontend/src/pages/auth/Login.jsx',
    'frontend/src/pages/auth/Register.jsx']) {
    const s = read(f)
    assert.match(s, /<Logo /, `${f} uses the Logo component`)
    assert.ok(!/"bolt"|>bolt</.test(s), `${f} has no old bolt brand mark`)
  }
})

test('action buttons use on-action text, readable in dark mode', () => {
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)])
  for (const f of walk(path.join(root, 'frontend/src')).filter((x) => x.endsWith('.jsx'))) {
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
      if (line.includes('bg-action')) {
        assert.ok(!/text-white|text-on-primary(?![-\w])/.test(line),
          `${path.relative(root, f)}: action button with unreadable text: ${line.trim().slice(0, 90)}`)
      }
    }
  }
})

test('UI/UX Pro Max checklist basics stay in place', () => {
  const css = read('frontend/src/index.css')
  assert.match(css, /scroll-padding-top: 88px/, 'focus not obscured by sticky header')
  assert.match(css, /button:not\(:disabled\)[^}]*cursor: pointer/, 'clickable elements show pointer')
  assert.match(css, /:focus-visible \{\s*outline: 2px solid/, 'visible 2px keyboard focus')
  assert.match(css, /prefers-reduced-motion: reduce/, 'reduced motion respected')
})

test('deep UX pass: readable type, no iOS input zoom, themed selection', () => {
  const css = read('frontend/src/index.css')
  assert.match(css, /line-height: 1\.55/, 'body line height')
  assert.match(css, /text-wrap: balance/, 'balanced headings')
  assert.match(css, /::selection/, 'themed selection')
  assert.match(css, /max-width: 767px[\s\S]*?font-size: 16px/, 'mobile inputs at 16px, no iOS zoom')
})
