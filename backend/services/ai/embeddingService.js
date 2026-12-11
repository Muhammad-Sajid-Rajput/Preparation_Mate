const { GoogleGenerativeAI } = require('@google/generative-ai');
const ApiUsageLog = require('../../models/ApiUsageLog');
const {
  getNextGeminiKey: getNextKey,
  GEMINI_KEYS,
  EMBED_MODEL,
  AI_CALL_TIMEOUT_MS,
  AI_MAX_EMBED_CHUNKS_PER_NOTE,
  capPrompt,
  createAttemptBudget,
  withTimeout,
  AttemptCapError,
} = require('../../config/ai');
const { assertWithinDailySpendCeiling } = require('./spendCeiling');

const isRateLimitError = (err) =>
  err.status === 429 ||
  err.message?.toLowerCase().includes('quota') ||
  err.message?.toLowerCase().includes('rate limit') ||
  err.message?.toLowerCase().includes('429');

const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const callWithBackoff = async (fn, budget, maxRetries = 3, initialDelay = 1000) => {
  let attempt = 0;
  while (attempt < maxRetries) {
    budget.consume();
    try {
      return await withTimeout(fn(), AI_CALL_TIMEOUT_MS);
    } catch (err) {
      attempt++;
      if (err instanceof AttemptCapError) throw err;
      if (attempt >= maxRetries || !isRateLimitError(err) || budget.exhausted) {
        throw err;
      }
      const delay = Math.min(initialDelay * Math.pow(2, attempt), 8000);
      console.warn(`[embeddingService] Rate limited. Retrying in ${delay}ms... (Attempt ${attempt}/${maxRetries})`);
      await wait(delay);
    }
  }
};

/**
 * Embed a single string of text.
 * @param {string} text 
 * @param {object} opts 
 * @param {string} opts.userId - User ID for logging
 * @param {string} opts.endpoint - Endpoint category
 */
const embedText = async (text, opts = {}) => {
  const { userId = null, endpoint = '/ai/embed', feature = 'chat' } = opts;
  await assertWithinDailySpendCeiling();
  const cappedText = capPrompt(text);
  // One embedding is one logical call: its retries share a small budget
  // (one try per key at most, backoff included). Batch size is bounded
  // separately by the per-note chunk cap in embedTexts.
  const budget = opts.attemptBudget || createAttemptBudget(Math.max(1, GEMINI_KEYS.length));
  const start = Date.now();
  let lastError = null;

  // Try different API keys on rate limit
  for (let i = 0; i < Math.max(1, GEMINI_KEYS.length) && !budget.exhausted; i++) {
    const apiKey = getNextKey();
    try {
      const result = await callWithBackoff(async () => {
        const client = new GoogleGenerativeAI(apiKey);
        const model = client.getGenerativeModel(
          { model: EMBED_MODEL },
          { timeout: AI_CALL_TIMEOUT_MS }
        );
        return model.embedContent(cappedText);
      }, budget);

      const durationMs = Date.now() - start;

      // Log successful usage
      await ApiUsageLog.create({
        provider: 'gemini',
        model: EMBED_MODEL,
        endpoint,
        feature,
        userId,
        durationMs,
        status: 'success',
      }).catch(() => {});

      return result.embedding.values;
    } catch (err) {
      lastError = err;
      console.error(`[embeddingService] Attempt failed:`, err.message);
      if (err instanceof AttemptCapError) break;
      if (!isRateLimitError(err)) {
        break;
      }
    }
  }

  // Log error usage
  const durationMs = Date.now() - start;
  await ApiUsageLog.create({
    provider: 'gemini',
    model: EMBED_MODEL,
    endpoint,
    feature,
    userId,
    durationMs,
    status: 'error',
    errorMessage: lastError?.message,
  }).catch(() => {});

  const error = new Error(`Embedding failed: ${lastError?.message}`);
  error.statusCode = 503;
  throw error;
};

// Bound chunks embedded per quota unit. Past the cap, sample evenly
// across the document (keeping original indexes) instead of embedding
// only the first pages or every chunk. Callers store exactly the
// returned subset, so chunkCount and citations stay honest.
const selectChunksToEmbed = (texts, cap = AI_MAX_EMBED_CHUNKS_PER_NOTE) => {
  const list = Array.isArray(texts) ? texts : [];
  const limit = Math.max(1, cap);
  if (list.length <= limit) return list.map((text, index) => ({ text, index }));
  const selected = [];
  const seen = new Set();
  for (let i = 0; i < limit; i++) {
    const index = Math.floor((i * list.length) / limit);
    if (seen.has(index)) continue;
    seen.add(index);
    selected.push({ text: list[index], index });
  }
  return selected;
};

/**
 * Embed multiple strings, capped per note (see selectChunksToEmbed).
 * Returns one vector per selected text, in selection order. Callers
 * that need original chunk indexes select first, then pass the
 * selected texts here; the cap applied again is then a no-op.
 */
const embedTexts = async (texts, opts = {}) => {
  await assertWithinDailySpendCeiling();
  const selected = selectChunksToEmbed(texts, opts.maxChunks);
  const results = [];
  for (const { text } of selected) {
    results.push(await embedText(text, opts));
  }
  return results;
};

module.exports = {
  embedText,
  embedTexts,
  selectChunksToEmbed,
  EMBED_MODEL,
};
