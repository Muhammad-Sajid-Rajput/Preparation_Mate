const express      = require('express')
const helmet       = require('helmet')
const cors         = require('cors')
const morgan       = require('morgan')
const cookieParser = require('cookie-parser')
const mongoose     = require('mongoose')
const errorHandler = require('./middleware/errorHandler')
const normalizeBody = require('./middleware/normalizeBody')
const { redactSensitiveUrl } = require('./utils/credentials')
const { parseTrustProxy, normalizeClientUrl } = require('./config/env')
const { standard } = require('./middleware/rateLimiter')
const noStore = require('./middleware/noStore')
const { createHealthHandler } = require('./utils/health')
const { verifyEmailTransport } = require('./utils/emailSender')
const { logger } = require('./utils/logger')
const { version } = require('./package.json')

const authRoutes      = require('./routes/auth')
const userRoutes      = require('./routes/users')
const notesRoutes     = require('./routes/notes')
const quizzesRoutes   = require('./routes/quizzes')
const chatRoutes      = require('./routes/chat')
const plannerRoutes   = require('./routes/planner')
const gapsRoutes      = require('./routes/gaps')
const interviewRoutes = require('./routes/interview')
const resumeRoutes    = require('./routes/resume')
const clientErrorRoutes = require('./routes/clientErrors')

const app = express()

// Behind a reverse proxy (Render and similar), set TRUST_PROXY=1 so
// req.ip is the client IP and IP rate limiters do not treat every
// visitor as one shared proxy address. Leave unset when the app is
// exposed directly, so clients cannot spoof X-Forwarded-For.
const trustProxy = parseTrustProxy(process.env.TRUST_PROXY)
if (trustProxy) app.set('trust proxy', trustProxy)

app.use(helmet())
app.use(cors({
  // Normalized: a CLIENT_URL pasted with a trailing slash would
  // otherwise match no browser Origin and break every request.
  origin:      normalizeClientUrl(process.env.CLIENT_URL) || process.env.CLIENT_URL,
  credentials: true,
}))
// Structured access log: one JSON line per request, same shape as
// every other server log. The URL is redacted first so reset
// tokens and other secrets in query strings never reach the log.
app.use(morgan((tokens, req, res) => {
  logger.info('http_request', {
    method: tokens.method(req, res),
    url: redactSensitiveUrl(req.originalUrl || req.url),
    status: Number(tokens.status(req, res)) || null,
    responseTimeMs: Number(tokens['response-time'](req, res)) || null,
    contentLength: tokens.res(req, res, 'content-length') || null,
    ip: req.ip,
  })
  return null
}))
// Largest legitimate JSON body is an 8000-character interview answer or
// a 50-topic planner payload, both far under 100kb. File uploads are
// multipart and bounded separately by multer, never by this limit.
app.use(express.json({ limit: '100kb' }))
// Bodyless / non-object JSON reaches validators as {}, not null.
app.use(normalizeBody)
app.use(cookieParser())

app.use('/api', noStore)
app.use('/api', standard)
app.use('/api/auth',      authRoutes)
app.use('/api/users',     userRoutes)
app.use('/api/notes',     notesRoutes)
app.use('/api/quizzes',   quizzesRoutes)
app.use('/api/chat',      chatRoutes)
app.use('/api/planner',   plannerRoutes)
app.use('/api/gaps',      gapsRoutes)
app.use('/api/career/interview', interviewRoutes)
app.use('/api/career/resume',    resumeRoutes)
app.use('/api/client-errors',   clientErrorRoutes)

// Health check: database ping plus cached email verification, with
// uptime and version. Database down is 503; email down is a 200
// "degraded" body (a restart cannot fix SMTP credentials). See
// utils/health.js for the full semantics.
app.get('/api/health', createHealthHandler({
  getDbState: () => mongoose.connection.readyState,
  pingDb: () => mongoose.connection.db.admin().ping(),
  verifyEmail: verifyEmailTransport,
  version,
}))

app.use('/api', (_req, res) => {
  res.status(404).json({ success: false, error: 'Not found' })
})

app.use(errorHandler)

module.exports = app
