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
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}. See backend/.env.example.`)
  }
  return true
}

module.exports = { validateEnv, REQUIRED }
