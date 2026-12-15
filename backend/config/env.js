const { VALID_SAMESITE } = require('./cookies')

// CLIENT_URL is an origin, but operators paste it with a trailing
// slash (https://app.example.com/). Used raw, that breaks CORS
// (browsers send Origin without the slash, so nothing matches) and
// doubles the slash in password-reset links. Normalize once here
// and use the result everywhere: trim, drop trailing slashes, and
// reduce a parseable URL to its origin. Unparseable values pass
// through slash-stripped so validateEnv can report them.
const normalizeClientUrl = (value) => {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  try {
    return new URL(trimmed).origin
  } catch {
    return trimmed
  }
}

// TRUST_PROXY: unset/false/0 means no proxy is trusted. 'true' or a
// positive integer trusts that many proxy hops (use 1 behind Render
// or a similar single reverse proxy, so IP rate limiters see the
// real client IP instead of one shared proxy IP). Anything else is
// a misconfiguration and returns null so validation can reject it.
const parseTrustProxy = (value) => {
  if (value === undefined || value === null || value === '') return false
  const normalized = String(value).trim().toLowerCase()
  if (normalized === 'false' || normalized === '0') return false
  if (normalized === 'true') return 1
  if (/^\d+$/.test(normalized)) return Number(normalized)
  return null
}

// Only these NODE_ENV values are understood. Anything else (a typo
// like "prodution", or "staging") would silently get development
// behaviour everywhere the code checks NODE_ENV === 'production':
// non-secure strict cookie, downgraded warnings, dev logs. Unset is
// allowed and means development, matching those same checks.
const VALID_NODE_ENVS = ['development', 'test', 'production']

// The JWT secrets printed in backend/.env.example are public to anyone
// with the repo. They are long enough to pass the length check, so
// reject them (and obvious placeholder shapes) by name: copying the
// example file and filling in only the database line must not produce
// forgeable tokens.
const PLACEHOLDER_SECRETS = new Set([
  'change_this_access_secret_min_32_chars',
  'change_this_refresh_secret_min_32_chars',
])

const isPlaceholderSecret = (value) => {
  const normalized = String(value).trim().toLowerCase()
  return PLACEHOLDER_SECRETS.has(normalized)
    || /^(change[_-]?this|change[_-]?me|your[_-]|placeholder|example[_-])/.test(normalized)
}

const isLocalhostUrl = (value) => {
  let hostname
  try {
    hostname = new URL(value).hostname.toLowerCase().replace(/^\[|\]$/g, '')
  } catch {
    return false
  }
  return hostname === 'localhost'
    || hostname.endsWith('.localhost')
    || hostname === '127.0.0.1'
    || hostname === '::1'
    || hostname === '0.0.0.0'
}

// Startup validation: fail fast with the names of missing required variables.
const REQUIRED = [
  'MONGODB_URI',
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'CLIENT_URL',
]

const validateEnv = (env = process.env) => {
  const missing = REQUIRED.filter((name) => !env[name])
  if (!env.GEMINI_API_KEY_1 && !env.GEMINI_API_KEY_2 && !env.GEMINI_API_KEY_3) {
    missing.push('GEMINI_API_KEY_1 (or _2/_3)')
  }
  if (!env.GROQ_API_KEY_1 && !env.GROQ_API_KEY_2 && !env.GROQ_API_KEY_3) {
    missing.push('GROQ_API_KEY_1 (or _2/_3)')
  }
  for (const name of ['JWT_ACCESS_EXPIRES', 'JWT_REFRESH_EXPIRES']) {
    if (env[name] && !/^[1-9]\d*(s|m|h|d)$/.test(env[name])) {
      missing.push(`${name} (must look like 15m or 7d)`)
    }
  }
  if (env.COOKIE_SAMESITE && !VALID_SAMESITE.includes(env.COOKIE_SAMESITE.trim().toLowerCase())) {
    missing.push('COOKIE_SAMESITE (must be strict, lax, or none)')
  }
  for (const name of [
    'AI_CALL_TIMEOUT_MS', 'AI_MAX_ATTEMPTS_PER_REQUEST', 'AI_MAX_OUTPUT_TOKENS',
    'AI_MAX_EMBED_CHUNKS_PER_NOTE', 'AI_MAX_PROMPT_CHARS',
    'AI_SSE_HEARTBEAT_MS', 'AI_SSE_IDLE_TIMEOUT_MS',
  ]) {
    if (env[name] && !/^\d+$/.test(env[name].trim())) {
      missing.push(`${name} (must be a positive integer)`)
    }
  }
  for (const name of ['AI_COST_PER_1K_TOKENS_USD', 'DAILY_BUDGET_USD']) {
    // Zero is rejected, not treated as "disabled": a rate of 0 prices
    // every token at $0 and a budget of 0 reads as a ceiling while
    // enforcing nothing. Leave both unset to disable explicitly.
    if (env[name] && !(parseFloat(env[name]) > 0)) {
      missing.push(`${name} (must be a positive number; 0 does not disable the spend ceiling, leave it unset)`)
    }
  }
  if (parseTrustProxy(env.TRUST_PROXY) === null) {
    missing.push('TRUST_PROXY (must be true, false, or a positive integer)')
  }
  // Cloudinary and email are load-bearing in production: uploads fail
  // without Cloudinary and nobody can verify an account or reset a
  // password without email. Fail startup there instead of failing
  // users later. In development, warn (returned for the caller to log)
  // so local work without those services still runs.
  const warnings = []
  // Spend ceiling: both values are needed to enforce it. Missing either
  // in production is not a startup failure (that would take the whole
  // API down over a budget setting), but it must be loud: free accounts
  // plus email-only verification means multi-account AI abuse would be
  // bounded only by per-account quotas and the provider keys.
  const spendConfigured = parseFloat(env.DAILY_BUDGET_USD) > 0
    && parseFloat(env.AI_COST_PER_1K_TOKENS_USD) > 0
  if (!spendConfigured) {
    const msg = 'WARNING: AI daily spend ceiling is NOT enforced '
      + '(set both DAILY_BUDGET_USD and a non-zero AI_COST_PER_1K_TOKENS_USD). '
      + 'AI spend is bounded only by per-account quotas and provider keys.'
    if (env.NODE_ENV === 'production') warnings.push(msg)
    else if (env.DAILY_BUDGET_USD || env.AI_COST_PER_1K_TOKENS_USD) warnings.push(msg)
  }
  const serviceGroups = [
    ['Cloudinary (note and resume uploads)', ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET']],
  ]
  // Email: either Resend over HTTPS (RESEND_API_KEY + EMAIL_FROM,
  // works where outbound SMTP ports are blocked) or full SMTP config.
  const emailConfigured = (env.RESEND_API_KEY && env.EMAIL_FROM)
    || (env.EMAIL_HOST && env.EMAIL_PORT && env.EMAIL_USER && env.EMAIL_PASS && env.EMAIL_FROM)
  if (!emailConfigured) {
    const msg = 'Email (OTP verification and password reset) is not configured '
      + '(set RESEND_API_KEY + EMAIL_FROM, or EMAIL_HOST, EMAIL_PORT, EMAIL_USER, EMAIL_PASS, EMAIL_FROM)'
    if (env.NODE_ENV === 'production') missing.push(`${msg} (required in production)`)
    else warnings.push(`${msg}; related features will fail until it is set.`)
  }
  for (const [label, names] of serviceGroups) {
    const absent = names.filter((name) => !env[name])
    if (absent.length === 0) continue
    if (env.NODE_ENV === 'production') {
      missing.push(`${absent.join(', ')} (required in production for ${label})`)
    } else {
      warnings.push(`${label} is not configured (missing ${absent.join(', ')}); related features will fail until it is set.`)
    }
  }
  if (env.EMAIL_PORT && !/^\d+$/.test(String(env.EMAIL_PORT).trim())) {
    missing.push('EMAIL_PORT (must be a number)')
  }
  if (env.NODE_ENV && !VALID_NODE_ENVS.includes(env.NODE_ENV)) {
    missing.push(`NODE_ENV (must be development, test, or production; got "${env.NODE_ENV}")`)
  }
  if (env.CLIENT_URL && !/^https?:\/\//.test(env.CLIENT_URL)) {
    missing.push('CLIENT_URL (must start with http:// or https://)')
  }
  if (env.CLIENT_URL && normalizeClientUrl(env.CLIENT_URL) !== env.CLIENT_URL) {
    warnings.push(
      `CLIENT_URL "${env.CLIENT_URL}" is not a bare origin; `
      + `using "${normalizeClientUrl(env.CLIENT_URL)}" for CORS and email links. `
      + 'Set it to the exact frontend origin with no trailing slash or path.'
    )
  }
  // A localhost CLIENT_URL in production means CORS only allows a
  // local frontend and password-reset links point at the user's own
  // machine. It is the .env.example default, so reject it there
  // instead of deploying a backend no real frontend can call.
  if (env.NODE_ENV === 'production' && env.CLIENT_URL && isLocalhostUrl(env.CLIENT_URL)) {
    missing.push('CLIENT_URL (must be the deployed frontend origin in production, not localhost)')
  }
  for (const name of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']) {
    if (env[name] && isPlaceholderSecret(env[name])) {
      missing.push(`${name} (is the published .env.example placeholder; generate a long random secret)`)
    }
  }
  // Identical access and refresh secrets collapse the two token
  // types into one: a leaked access secret could mint refresh tokens.
  if (env.JWT_ACCESS_SECRET && env.JWT_REFRESH_SECRET
    && env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    missing.push('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET (must be different secrets)')
  }
  for (const name of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']) {
    if (env[name] && env[name].length < 32) {
      const msg = `${name} is shorter than 32 characters; use a long random secret.`
      if (env.NODE_ENV === 'production') missing.push(msg)
      else warnings.push(msg)
    }
  }
  if (missing.length > 0) {
    throw new Error(`Missing or invalid environment variables: ${missing.join(', ')}. See backend/.env.example.`)
  }
  validateEnv.warnings = warnings
  return true
}

module.exports = { validateEnv, parseTrustProxy, normalizeClientUrl }
