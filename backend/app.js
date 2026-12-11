const express      = require('express')
const helmet       = require('helmet')
const cors         = require('cors')
const morgan       = require('morgan')
const cookieParser = require('cookie-parser')
const mongoose     = require('mongoose')
const errorHandler = require('./middleware/errorHandler')
const { redactSensitiveUrl } = require('./utils/credentials')
const { parseTrustProxy } = require('./config/env')
const { standard } = require('./middleware/rateLimiter')

const authRoutes      = require('./routes/auth')
const userRoutes      = require('./routes/users')
const notesRoutes     = require('./routes/notes')
const quizzesRoutes   = require('./routes/quizzes')
const chatRoutes      = require('./routes/chat')
const plannerRoutes   = require('./routes/planner')
const gapsRoutes      = require('./routes/gaps')
const interviewRoutes = require('./routes/interview')
const resumeRoutes    = require('./routes/resume')
const adminRoutes     = require('./routes/admin')

const app = express()

// Behind a reverse proxy (Render and similar), set TRUST_PROXY=1 so
// req.ip is the client IP and IP rate limiters do not treat every
// visitor as one shared proxy address. Leave unset when the app is
// exposed directly, so clients cannot spoof X-Forwarded-For.
const trustProxy = parseTrustProxy(process.env.TRUST_PROXY)
if (trustProxy) app.set('trust proxy', trustProxy)

app.use(helmet())
app.use(cors({
  origin:      process.env.CLIENT_URL,
  credentials: true,
}))
// Never write reset tokens or other secrets from query strings to logs.
morgan.token('url', (req) => redactSensitiveUrl(req.originalUrl || req.url))
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'))
// Largest legitimate JSON body is an 8000-character interview answer or
// a 50-topic planner payload, both far under 100kb. File uploads are
// multipart and bounded separately by multer, never by this limit.
app.use(express.json({ limit: '100kb' }))
app.use(cookieParser())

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
app.use('/api/admin',     adminRoutes)

// Health check endpoint
app.get('/api/health', (_req, res) => {
  const connected = mongoose.connection.readyState === 1
  res.status(connected ? 200 : 503).json({
    status: connected ? 'ok' : 'degraded',
    db: connected ? 'connected' : 'disconnected',
    timestamp: new Date().toISOString(),
  })
})

app.use('/api', (_req, res) => {
  res.status(404).json({ success: false, error: 'Not found' })
})

app.use(errorHandler)

module.exports = app
