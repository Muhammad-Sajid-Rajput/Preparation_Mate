// Structured JSON logging: one JSON object per line so host log
// drains (Render and similar) can filter by level/event instead of
// scraping free text. Every field passes through redaction first:
// provider error messages and URLs have carried API keys and tokens
// in query strings before, and logs are the easiest place for a
// secret to outlive its usefulness.

const SENSITIVE_KEY = /(pass(word)?|secret|token|api[_-]?key|authorization|cookie|otp|credential|private[_-]?key)/i

// Redact secret-looking values inside free text: query params
// (?api_key=..., &refreshToken=...), bearer tokens, and
// key: value / key=value pairs.
const redactString = (value) => String(value)
  .replace(/([?&](?:[^=&#]*(?:token|secret|password|api[_-]?key|otp|code|authorization)[^=&#]*)=)[^&#\s]*/gi, '$1[redacted]')
  .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/g, '$1 [redacted]')
  .replace(/\b(api[_-]?key|access[_-]?token|refresh[_-]?token|password|secret)(\s*[:=]\s*)[^\s,;]+/gi, '$1$2[redacted]')
  // Bare provider key shapes, in case one lands in an error message
  // without a label: Google AIza..., Groq gsk_..., OpenAI-style sk-....
  .replace(/\bAIza[0-9A-Za-z_-]{10,}/g, '[redacted]')
  .replace(/\bgsk_[0-9A-Za-z]{10,}/g, '[redacted]')
  .replace(/\bsk-[0-9A-Za-z_-]{16,}/g, '[redacted]')

const redactValue = (value, depth = 0) => {
  if (typeof value === 'string') return redactString(value)
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message || ''),
      ...(value.code ? { code: value.code } : {}),
      ...(value.stack ? { stack: redactString(value.stack) } : {}),
    }
  }
  if (!value || typeof value !== 'object') return value
  if (depth > 4) return '[truncated]'
  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1))
  const out = {}
  for (const [key, item] of Object.entries(value)) {
    out[key] = SENSITIVE_KEY.test(key) ? '[redacted]' : redactValue(item, depth + 1)
  }
  return out
}

const createLogger = ({ sink, now } = {}) => {
  const write = sink || ((level, line) => {
    if (level === 'error') process.stderr.write(`${line}\n`)
    else process.stdout.write(`${line}\n`)
  })
  const clock = now || (() => new Date().toISOString())

  const log = (level, event, fields = {}) => {
    let line
    try {
      line = JSON.stringify({
        time: clock(),
        level,
        event: String(event),
        ...redactValue(fields && typeof fields === 'object' ? fields : { detail: fields }),
      })
    } catch {
      // Circular or otherwise unserializable fields must never take
      // down the request that was only trying to log.
      line = JSON.stringify({ time: clock(), level, event: String(event), detail: '[unserializable]' })
    }
    write(level, line)
  }

  return {
    info: (event, fields) => log('info', event, fields),
    warn: (event, fields) => log('warn', event, fields),
    error: (event, fields) => log('error', event, fields),
    log,
  }
}

const logger = createLogger()

module.exports = { logger, createLogger, redactString, redactValue }
