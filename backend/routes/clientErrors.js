const express = require('express')
const { makeLimiter } = require('../middleware/rateLimiter')
const { alertError } = require('../utils/errorAlerts')
const { logger } = require('../utils/logger')

const router = express.Router()

// Frontend crash reports. Unauthenticated on purpose: a crash can
// happen on the login page or with an expired session, and the
// report carries no account data. Abuse is bounded three ways: a
// strict per-IP limiter here, hard length caps on every field, and
// the alert module cooldown plus daily cap behind it.
const clientErrorLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many error reports. Please try again later.',
})

const clean = (value, max) => (
  typeof value === 'string' ? value.slice(0, max) : ''
)

router.post('/', clientErrorLimiter, async (req, res) => {
  const message = clean(req.body?.message, 500).trim()
  if (!message) {
    return res.status(400).json({ success: false, error: 'message is required' })
  }

  const path = clean(req.body?.path, 200)
  const stack = clean(req.body?.stack, 2000)

  logger.error('client_error', { message, path })
  await alertError({ source: 'frontend', message, stack, path })

  return res.status(202).json({ success: true })
})

module.exports = router
