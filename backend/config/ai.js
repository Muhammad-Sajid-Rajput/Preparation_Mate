// Single source of truth for AI providers: keys, model names, key rotation.
const GEMINI_KEYS = [
  process.env.GEMINI_API_KEY_1,
  process.env.GEMINI_API_KEY_2,
  process.env.GEMINI_API_KEY_3,
].filter(Boolean)

const GROQ_KEYS = [
  process.env.GROQ_API_KEY_1,
  process.env.GROQ_API_KEY_2,
  process.env.GROQ_API_KEY_3,
].filter(Boolean)

const FLASH_MODEL = process.env.GEMINI_FLASH_MODEL || 'gemini-3.5-flash-lite'
const PRO_MODEL = process.env.GEMINI_PRO_MODEL || 'gemini-3-flash-preview'
const PLANNER_MODEL = process.env.GEMINI_PLANNER_MODEL || FLASH_MODEL
const EMBED_MODEL = process.env.GEMINI_EMBED_MODEL || 'gemini-embedding-2'
const GROQ_MAIN_MODEL = process.env.GROQ_MAIN_MODEL || 'openai/gpt-oss-120b'
const GROQ_FALLBACK_MODEL = process.env.GROQ_FALLBACK_MODEL || 'meta-llama/Llama-3.3-70B-Instruct'

let geminiKeyIndex = 0
let groqKeyIndex = 0

const getNextGeminiKey = () => {
  if (GEMINI_KEYS.length === 0) return null
  const key = GEMINI_KEYS[geminiKeyIndex]
  geminiKeyIndex = (geminiKeyIndex + 1) % GEMINI_KEYS.length
  return key
}

const getNextGroqKey = () => {
  if (GROQ_KEYS.length === 0) return null
  const key = GROQ_KEYS[groqKeyIndex]
  groqKeyIndex = (groqKeyIndex + 1) % GROQ_KEYS.length
  return key
}

const isQuotaError = (err) =>
  err?.status === 429 ||
  err?.message?.toLowerCase().includes('quota') ||
  err?.message?.toLowerCase().includes('rate limit') ||
  err?.message?.toLowerCase().includes('resource exhausted') ||
  err?.message?.toLowerCase().includes('429')

module.exports = {
  GEMINI_KEYS,
  GROQ_KEYS,
  FLASH_MODEL,
  PRO_MODEL,
  PLANNER_MODEL,
  EMBED_MODEL,
  GROQ_MAIN_MODEL,
  GROQ_FALLBACK_MODEL,
  getNextGeminiKey,
  getNextGroqKey,
  isQuotaError,
}
