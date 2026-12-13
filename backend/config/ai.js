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
const GROQ_FALLBACK_MODEL = process.env.GROQ_FALLBACK_MODEL || 'llama-3.3-70b-versatile'
// Output dimensions of EMBED_MODEL (gemini-embedding-2 returns 3072 by
// default). Stored on every chunk/note and checked at retrieval time;
// the Atlas vector index must be built with the same number. If you
// change GEMINI_EMBED_MODEL, set this to that model's dimensions and
// re-embed existing notes: old vectors are not comparable.
const EMBED_DIMENSIONS = parseInt(process.env.GEMINI_EMBED_DIMENSIONS, 10) > 0
  ? parseInt(process.env.GEMINI_EMBED_DIMENSIONS, 10) : 3072
const VECTOR_INDEX_NAME = 'vector_index'

// ─── Cost and latency limits ─────────────────────────────
// Every AI request is bounded three ways: each provider call has a
// timeout, the whole request (key rotation, model chain, and provider
// fallback combined) has a total attempt cap, and generations have an
// output token cap. All are env-configured; see backend/.env.example.
const parsePositiveInt = (value, fallback, max) => {
  const n = parseInt(value, 10)
  if (!Number.isFinite(n) || n <= 0) return fallback
  return max ? Math.min(n, max) : n
}

const AI_CALL_TIMEOUT_MS = parsePositiveInt(process.env.AI_CALL_TIMEOUT_MS, 30000, 300000)
const AI_MAX_ATTEMPTS_PER_REQUEST = parsePositiveInt(process.env.AI_MAX_ATTEMPTS_PER_REQUEST, 8, 50)
const AI_MAX_OUTPUT_TOKENS = parsePositiveInt(process.env.AI_MAX_OUTPUT_TOKENS, 8192, 32768)
// One uploaded PDF is one quota unit, so the number of chunks embedded
// for it is capped: chunks past the cap are sampled evenly across the
// document instead of embedding every chunk (previously up to ~278
// embedding calls for a single quota unit).
const AI_MAX_EMBED_CHUNKS_PER_NOTE = parsePositiveInt(process.env.AI_MAX_EMBED_CHUNKS_PER_NOTE, 100, 1000)
// Hard cap on prompt size sent to any provider, whatever the caller built.
const AI_MAX_PROMPT_CHARS = parsePositiveInt(process.env.AI_MAX_PROMPT_CHARS, 60000, 500000)
const AI_SSE_HEARTBEAT_MS = parsePositiveInt(process.env.AI_SSE_HEARTBEAT_MS, 15000, 120000)
const AI_SSE_IDLE_TIMEOUT_MS = parsePositiveInt(process.env.AI_SSE_IDLE_TIMEOUT_MS, 60000, 600000)

const clampMaxOutputTokens = (requested) =>
  Math.min(AI_MAX_OUTPUT_TOKENS, parsePositiveInt(requested, AI_MAX_OUTPUT_TOKENS))

// Model chains must not repeat a model: the planner chain used to be
// [flash, pro, flash] because PLANNER_MODEL defaults to FLASH_MODEL,
// which retried the same failing model with every key a second time.
const dedupeChain = (chain) => [...new Set((chain || []).filter(Boolean))]

// Single-string prompts carry instructions at the head and the task
// or question at the tail, so an over-cap prompt loses its middle,
// never its end: front truncation used to delete the final question
// (or the output-format instruction) while keeping all the history.
const capPrompt = (prompt, maxChars = AI_MAX_PROMPT_CHARS) => {
  const text = typeof prompt === 'string' ? prompt : String(prompt ?? '')
  const cap = Math.max(0, Math.floor(maxChars) || 0)
  if (text.length <= cap) return text
  if (cap === 0) return ''
  const marker = '\n...[truncated]...\n'
  if (cap <= marker.length) return text.slice(0, cap)
  const keep = cap - marker.length
  const head = Math.ceil(keep / 2)
  return text.slice(0, head) + marker + text.slice(text.length - (keep - head))
}

class AttemptCapError extends Error {
  constructor(max) {
    super(`AI attempt cap reached (${max} provider calls for one request). Please try again in a moment.`)
    this.name = 'AttemptCapError'
    this.statusCode = 503
    this.code = 'AI_ATTEMPT_CAP'
  }
}

class AiTimeoutError extends Error {
  constructor(timeoutMs) {
    super(`AI provider call timed out after ${timeoutMs}ms. Please try again in a moment.`)
    this.name = 'AiTimeoutError'
    this.statusCode = 504
    this.code = 'AI_TIMEOUT'
  }
}

// One budget shared across key rotation, model chain, backoff retries,
// and provider fallback, so retries cannot multiply across layers.
const createAttemptBudget = (max = AI_MAX_ATTEMPTS_PER_REQUEST) => {
  const limit = parsePositiveInt(max, AI_MAX_ATTEMPTS_PER_REQUEST, 50)
  let used = 0
  return {
    get limit() { return limit },
    get used() { return used },
    get remaining() { return Math.max(0, limit - used) },
    get exhausted() { return used >= limit },
    consume() {
      if (used >= limit) throw new AttemptCapError(limit)
      used += 1
      return used
    },
  }
}

// Per-call timeout. Where the SDK supports a timeout or AbortSignal we
// pass it as well; this race is the backstop. Note honestly: racing a
// promise stops us waiting and stops further retries, but a provider
// call already in flight may still complete (and bill) server-side.
const withTimeout = (promise, timeoutMs = AI_CALL_TIMEOUT_MS) => {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new AiTimeoutError(timeoutMs)), timeoutMs)
    if (timer.unref) timer.unref()
  })
  return Promise.race([Promise.resolve(promise), timeout])
    .finally(() => clearTimeout(timer))
}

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

module.exports = {
  GEMINI_KEYS,
  GROQ_KEYS,
  FLASH_MODEL,
  PRO_MODEL,
  PLANNER_MODEL,
  EMBED_MODEL,
  EMBED_DIMENSIONS,
  VECTOR_INDEX_NAME,
  GROQ_MAIN_MODEL,
  GROQ_FALLBACK_MODEL,
  getNextGeminiKey,
  getNextGroqKey,
  parsePositiveInt,
  AI_CALL_TIMEOUT_MS,
  AI_MAX_ATTEMPTS_PER_REQUEST,
  AI_MAX_OUTPUT_TOKENS,
  AI_MAX_EMBED_CHUNKS_PER_NOTE,
  AI_MAX_PROMPT_CHARS,
  AI_SSE_HEARTBEAT_MS,
  AI_SSE_IDLE_TIMEOUT_MS,
  clampMaxOutputTokens,
  dedupeChain,
  capPrompt,
  createAttemptBudget,
  withTimeout,
  AttemptCapError,
  AiTimeoutError,
}
