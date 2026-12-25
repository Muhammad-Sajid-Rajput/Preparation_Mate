const { logger } = require('./logger')

// Owner error alerts by email, through the same Resend or SMTP
// transport as OTP mail. No new vendor for closed beta.
//
// Safety rules, in order:
// - Alerting never throws and never blocks a response. Every path
//   ends in a resolved result object, and a failed send is logged.
// - The same error alerts at most once per cooldown window, so a
//   repeating bug sends one email, not hundreds. Repeats inside the
//   window are counted and reported in the next alert.
// - A hard daily cap bounds the worst case even if every error is
//   distinct, so alert mail cannot become a spam relay or a bill.
// - Nothing is sent unless ALERT_EMAIL_TO is set, so local and test
//   runs stay silent by default.

const truncate = (value, max) => {
  const text = String(value ?? '')
  return text.length > max ? `${text.slice(0, max)}...` : text
}

const fingerprintOf = ({ source, name, message, path }) => [
  source || 'backend',
  name || 'Error',
  truncate(message, 200).replace(/\d+/g, '#'),
  path || '',
].join('|')

const createErrorAlerter = ({
  send,
  to,
  now = () => Date.now(),
  cooldownMs = 60 * 60 * 1000,
  dailyCap = 20,
  log = logger,
} = {}) => {
  const seen = new Map()
  let sentDay = ''
  let sentToday = 0

  const alert = async ({
    source = 'backend',
    error,
    message,
    stack,
    method,
    path,
    status,
  } = {}) => {
    try {
      const recipient = typeof to === 'function' ? to() : to
      if (!recipient || typeof send !== 'function') {
        return { sent: false, reason: 'not_configured' }
      }

      const name = error?.name || 'Error'
      const text = message || error?.message || 'Unknown error'
      const fingerprint = fingerprintOf({ source, name, message: text, path })
      const at = now()

      const previous = seen.get(fingerprint)
      if (previous && at - previous.lastSentAt < cooldownMs) {
        previous.suppressed += 1
        return { sent: false, reason: 'cooldown', suppressed: previous.suppressed }
      }

      const day = new Date(at).toISOString().slice(0, 10)
      if (day !== sentDay) {
        sentDay = day
        sentToday = 0
      }
      if (sentToday >= dailyCap) {
        return { sent: false, reason: 'daily_cap' }
      }

      const suppressed = previous?.suppressed || 0
      const lines = [
        `Source: ${source}`,
        `Time: ${new Date(at).toISOString()}`,
        status ? `Status: ${status}` : null,
        method || path ? `Request: ${method || ''} ${path || ''}`.trim() : null,
        `Error: ${name}: ${truncate(text, 500)}`,
        suppressed > 0
          ? `This error also happened ${suppressed} more time(s) since the last alert.`
          : null,
        '',
        'Stack:',
        truncate(stack || error?.stack || 'No stack available', 2000),
        '',
        'Check the Render logs for the full structured error.',
      ].filter((line) => line !== null)

      await send({
        to: recipient,
        subject: `[Preparation Mate] ${source} error: ${truncate(text, 80)}`,
        text: lines.join('\n'),
      })

      seen.set(fingerprint, { lastSentAt: at, suppressed: 0 })
      sentToday += 1
      return { sent: true, suppressed }
    } catch (err) {
      log.error('error_alert_failed', { error: err })
      return { sent: false, reason: 'send_failed' }
    }
  }

  return { alert }
}

// Production singleton. The email transport is required lazily so
// importing this module in tests never builds an SMTP transporter.
let singleton = null
const alertError = (details) => {
  if (!singleton) {
    const { sendEmail } = require('./emailSender')
    singleton = createErrorAlerter({
      send: sendEmail,
      to: () => process.env.ALERT_EMAIL_TO,
    })
  }
  return singleton.alert(details)
}

module.exports = { createErrorAlerter, alertError }
