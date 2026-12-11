const Groq = require('groq-sdk')

const {
  GROQ_KEYS,
  GROQ_MAIN_MODEL: MAIN_MODEL,
  GROQ_FALLBACK_MODEL: FALLBACK_MODEL,
  getNextGroqKey,
  AI_CALL_TIMEOUT_MS,
  AI_MAX_PROMPT_CHARS,
  clampMaxOutputTokens,
  dedupeChain,
  capPrompt,
  createAttemptBudget,
  withTimeout,
  AttemptCapError,
} = require('./ai')
const { assertWithinDailySpendCeiling } = require('../services/ai/spendCeiling')
const MODEL = MAIN_MODEL

const isGroqQuotaError = (err) =>
  err?.status === 429 ||
  err?.message?.toLowerCase().includes('rate limit') ||
  err?.message?.toLowerCase().includes('quota')

/**
 * Get a Groq client using the next key in rotation.
 * For streaming, caller creates the stream but we pick the key here.
 */
// maxRetries: 0 is load-bearing: the SDK retries twice by default,
// which silently multiplied every attempt this file counted.
const getClient = (apiKey = getNextGroqKey()) => new Groq({
  apiKey,
  timeout: AI_CALL_TIMEOUT_MS,
  maxRetries: 0,
})

// Bound total message size sent to the provider, whatever the caller
// assembled (history, retrieved context, system prompt).
const capMessages = (messages) => {
  let remaining = AI_MAX_PROMPT_CHARS
  return (Array.isArray(messages) ? messages : []).map((m) => {
    const content = typeof m?.content === 'string' ? m.content : String(m?.content ?? '')
    const capped = content.slice(0, Math.max(0, remaining))
    remaining -= capped.length
    return { ...m, content: capped }
  })
}

/**
 * Create a Groq chat completion with automatic key rotation on quota errors.
 * Returns a stream (for SSE) or text (for non-streaming).
 */
const createChatCompletion = async (messages, opts = {}) => {
  const { stream = false } = opts
  await assertWithinDailySpendCeiling()
  const maxTokens = clampMaxOutputTokens(opts.maxTokens || 1024)
  const cappedMessages = capMessages(messages)
  const budget = opts.attemptBudget || createAttemptBudget()
  const models = dedupeChain([MAIN_MODEL, FALLBACK_MODEL])

  let lastError = null
  for (const modelName of models) {
    for (let attempt = 0; attempt < GROQ_KEYS.length && !budget.exhausted; attempt++) {
      const apiKey = getNextGroqKey()
      const client = getClient(apiKey)
      // AbortSignal bounds the call itself; for streams it is cleared
      // once the stream is created so it cannot kill a live stream.
      // Idle time between chunks is bounded by the SSE layer.
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), AI_CALL_TIMEOUT_MS)
      if (timer.unref) timer.unref()
      try {
        budget.consume()
        return await withTimeout(client.chat.completions.create({
          model: modelName,
          messages: cappedMessages,
          stream,
          max_tokens: maxTokens,
          temperature: 0.7,
        }, { signal: controller.signal }), AI_CALL_TIMEOUT_MS)
      } catch (err) {
        lastError = err
        if (err instanceof AttemptCapError) break
        if (!isGroqQuotaError(err)) {
          // If it's a non-quota error, try the fallback model
          break
        }
        // Quota error: rotate to next key and retry
      } finally {
        clearTimeout(timer)
      }
    }
    if (budget.exhausted) break
  }
  // All keys + all models exhausted — fallback to Gemini
  if (opts.isFallback) {
    throw lastError || new Error('All Groq models and keys exhausted.')
  }

  try {
    console.warn(`[config/groq] Groq exhausted. Falling back to Gemini...`);
    const prompt = capPrompt(cappedMessages
      .map(m => `${m.role === 'system' ? 'Instruction' : m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
      .join('\n\n') + '\n\nAssistant:');

    if (stream) {
      const { generateStream } = require('../services/ai/geminiService');
      const geminiResult = await generateStream(prompt, { isFallback: true, attemptBudget: budget, maxOutputTokens: maxTokens });
      
      // Wrap Gemini stream to match Groq stream chunks format
      async function* wrapGeminiStream() {
        for await (const chunk of geminiResult.stream) {
          yield {
            choices: [
              {
                delta: {
                  content: chunk.text()
                }
              }
            ]
          };
        }
      }
      return wrapGeminiStream();
    } else {
      const { generateWithFallback } = require('./gemini');
      const geminiResult = await generateWithFallback(prompt, { isFallback: true, attemptBudget: budget, maxOutputTokens: maxTokens });
      return {
        choices: [
          {
            message: {
              content: geminiResult.text
            }
          }
        ]
      };
    }
  } catch (geminiErr) {
    console.error(`[config/groq] Gemini fallback failed:`, geminiErr.message);
    throw lastError || geminiErr;
  }
}

module.exports = { getClient, createChatCompletion, capMessages, MODEL, MAIN_MODEL, FALLBACK_MODEL, isGroqQuotaError }
