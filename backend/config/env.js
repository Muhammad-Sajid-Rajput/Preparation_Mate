const { VALID_SAMESITE } = require('./cookies')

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
    if (env[name] && !/^\d+(s|m|h|d)$/.test(env[name])) {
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
    if (env[name] && !(parseFloat(env[name]) >= 0)) {
      missing.push(`${name} (must be a non-negative number)`)
    }
  }
  if (parseTrustProxy(env.TRUST_PROXY) === null) {
    missing.push('TRUST_PROXY (must be true, false, or a positive integer)')
  }
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}. See backend/.env.example.`)
  }
  return true
}

module.exports = { validateEnv, REQUIRED, parseTrustProxy }
