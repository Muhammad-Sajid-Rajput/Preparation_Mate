// AI model identifiers, for display in UI and logging. These mirror
// the backend defaults in backend/config/ai.js; the backend env can
// override them, so treat this as display labelling, not truth.
export const AI_MODELS = {
  GEMINI_FLASH: 'gemini-3.5-flash-lite',
  GEMINI_PRO: 'gemini-3-flash-preview',
  GEMINI_PLANNER: 'gemini-3.5-flash-lite',
  GEMINI_EMBED: 'gemini-embedding-2',
  GROQ_MAIN: 'openai/gpt-oss-120b',
  GROQ_FALLBACK: 'llama-3.3-70b-versatile',
}

// Display-friendly names for model labels in admin dashboard
export const AI_MODEL_LABELS = {
  'gemini-3.5-flash-lite': 'Gemini 3.5 Flash Lite',
  'gemini-3-flash-preview': 'Gemini 3 Flash (Preview)',
  'gemini-embedding-2': 'Gemini Embedding 2',
  'openai/gpt-oss-120b': 'Groq GPT-OSS 120B',
  'llama-3.3-70b-versatile': 'Groq Llama 3.3 70B',
  // Older model names that may still appear in historical usage logs
  'gemini-3.5-flash': 'Gemini 3.5 Flash',
  'gemini-1.5-flash': 'Gemini 1.5 Flash',
  'gemini-2.0-flash': 'Gemini 2.0 Flash',
  'gemini-1.5-pro': 'Gemini 1.5 Pro',
}

export const getModelLabel = (modelKey) =>
  AI_MODEL_LABELS[modelKey] || modelKey || 'Unknown model'

// Which provider handles which feature first; each path falls back to
// the other provider when its primary is exhausted.
export const AI_PROVIDER_MAP = {
  chat: 'groq',
  quiz: 'gemini',
  planner: 'gemini',
  resume: 'gemini',
  interview: 'gemini',
  notes: 'gemini',
  embedding: 'gemini',
}
