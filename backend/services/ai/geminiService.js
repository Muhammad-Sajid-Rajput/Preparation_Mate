const { GoogleGenerativeAI } = require('@google/generative-ai');
const ApiUsageLog = require('../../models/ApiUsageLog');

const {
  GEMINI_KEYS: apiKeys,
  FLASH_MODEL,
  PRO_MODEL,
  GROQ_MAIN_MODEL,
  getNextGeminiKey: getNextKey,
  AI_CALL_TIMEOUT_MS,
  clampMaxOutputTokens,
  dedupeChain,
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

const getFeatureFromEndpoint = (endpoint) => {
  if (!endpoint) return 'unknown';
  if (endpoint.includes('/notes/upload')) return 'pdf';
  if (endpoint.includes('/chat/')) return 'chat';
  if (endpoint.includes('/resume/')) return 'resume';
  if (endpoint.includes('/quizzes/')) return 'quiz';
  if (endpoint.includes('/planner/')) return 'planner';
  if (endpoint.includes('/interview/')) return 'interview';
  return 'unknown';
};

const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Execute a callback with exponential backoff on rate limits. Every
 * try, including backoff retries, consumes from the shared per-request
 * attempt budget and is bounded by the per-call timeout, so retries
 * cannot multiply across key rotation, model chain, and fallback.
 */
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
      console.warn(`[geminiService] Rate limited. Retrying in ${delay}ms... (Attempt ${attempt}/${maxRetries})`);
      await wait(delay);
    }
  }
};

const buildModel = (apiKey, modelName, maxOutputTokens) => {
  const client = new GoogleGenerativeAI(apiKey);
  return client.getGenerativeModel(
    { model: modelName, generationConfig: { maxOutputTokens } },
    // SDK-supported request timeout; withTimeout is the backstop.
    { timeout: AI_CALL_TIMEOUT_MS }
  );
};

/**
 * Generate content using flash or fallback to pro, with key rotation.
 * @param {string} prompt 
 * @param {object} opts 
 * @param {boolean} opts.forceQuality - skip flash, go straight to pro
 * @param {string} opts.userId - user ID for usage log
 * @param {string} opts.endpoint - endpoint category for analytics
 * @param {string} opts.feature - explicit feature tracking category
 */
const generateWithFallback = async (prompt, opts = {}) => {
  const { forceQuality = false, userId = null, endpoint = '/ai/generate', feature = null, modelOverride = null } = opts;
  await assertWithinDailySpendCeiling();
  const cappedPrompt = capPrompt(prompt);
  const maxOutputTokens = clampMaxOutputTokens(opts.maxOutputTokens);
  const budget = opts.attemptBudget || createAttemptBudget();
  // Deduped: planner override defaults to flash, so the old chain was
  // [flash, pro, flash] and retried flash with every key twice.
  const modelChain = dedupeChain(modelOverride
    ? [modelOverride, PRO_MODEL, FLASH_MODEL]
    : (forceQuality ? [PRO_MODEL, FLASH_MODEL] : [FLASH_MODEL, PRO_MODEL]));

  let lastError = null;
  const start = Date.now();

  for (const modelName of modelChain) {
    let keyAttempts = 0;
    while (keyAttempts < apiKeys.length && !budget.exhausted) {
      keyAttempts++;
      const apiKey = getNextKey();

      try {
        const result = await callWithBackoff(async () => {
          const model = buildModel(apiKey, modelName, maxOutputTokens);
          return model.generateContent(cappedPrompt);
        }, budget);

        const durationMs = Date.now() - start;
        const text = result.response.text();

        // Log successful usage
        const tokensUsed = result.response.usageMetadata?.totalTokenCount ?? null;
        await ApiUsageLog.create({
          provider: 'gemini',
          model: modelName,
          endpoint,
          feature: feature || getFeatureFromEndpoint(endpoint),
          userId,
          tokensUsed,
          durationMs,
          status: 'success',
        }).catch(() => {});

        return {
          text,
          modelUsed: modelName,
          attempts: budget.used,
          tokensUsed,
        };
      } catch (err) {
        lastError = err;
        console.error(`[geminiService] Attempt failed on model ${modelName}:`, err.message);
        if (err instanceof AttemptCapError) break;
        if (!isRateLimitError(err)) {
          break; // Break key attempts loop if not a rate limit error (go to fallback model)
        }
      }
    }
  }

  // FALLBACK TO GROQ IF GEMINI FAILS
  if (opts.isFallback) {
    const error = new Error(`All Gemini models and keys exhausted. Last error: ${lastError?.message}`);
    error.statusCode = 503;
    throw error;
  }

  try {
    console.warn(`[geminiService] Gemini exhausted. Falling back to Groq Llama model...`);
    const { createChatCompletion, MODEL: GROQ_MODEL } = require('../../config/groq');
    const groqResponse = await createChatCompletion(
      [{ role: 'user', content: cappedPrompt }],
      { maxTokens: maxOutputTokens, isFallback: true, attemptBudget: budget }
    );
    const durationMs = Date.now() - start;
    const text = groqResponse.choices[0].message.content;

    // Log successful fallback usage
    const tokensUsed = groqResponse.usage?.total_tokens ?? null;
    await ApiUsageLog.create({
      provider: 'groq',
      model: GROQ_MODEL,
      endpoint,
      feature: feature || getFeatureFromEndpoint(endpoint),
      userId,
      tokensUsed,
      durationMs,
      status: 'success',
    }).catch(() => {});

    return {
      text,
      modelUsed: GROQ_MODEL,
      attempts: budget.used,
      tokensUsed,
    };
  } catch (groqErr) {
    console.error(`[geminiService] Groq fallback failed:`, groqErr.message);
    lastError = groqErr;
  }

  // Log error usage
  const durationMs = Date.now() - start;
  await ApiUsageLog.create({
    provider: 'gemini',
    model: modelChain[0],
    endpoint,
    feature: feature || getFeatureFromEndpoint(endpoint),
    userId,
    durationMs,
    status: 'error',
    errorMessage: lastError?.message,
  }).catch(() => {});

  const error = new Error(`All Gemini and Groq models/keys exhausted. Last error: ${lastError?.message}`);
  error.statusCode = 503;
  throw error;
};

/**
 * Generate a stream of content using flash or fallback to pro, with key rotation.
 * @param {string} prompt 
 * @param {object} opts 
 * @param {boolean} opts.forceQuality 
 * @param {string} opts.userId
 * @param {string} opts.endpoint
 * @param {string} opts.feature
 */
const generateStream = async (prompt, opts = {}) => {
  const { forceQuality = false, userId = null, endpoint = '/chat/stream', feature = 'chat' } = opts;
  await assertWithinDailySpendCeiling();
  const cappedPrompt = capPrompt(prompt);
  const maxOutputTokens = clampMaxOutputTokens(opts.maxOutputTokens);
  const budget = opts.attemptBudget || createAttemptBudget();
  const modelChain = dedupeChain(forceQuality ? [PRO_MODEL, FLASH_MODEL] : [FLASH_MODEL, PRO_MODEL]);

  let lastError = null;
  const start = Date.now();

  for (const modelName of modelChain) {
    let keyAttempts = 0;
    while (keyAttempts < apiKeys.length && !budget.exhausted) {
      keyAttempts++;
      const apiKey = getNextKey();

      try {
        // Timeout bounds stream creation (first response). Idle time
        // between chunks is bounded by the SSE layer in chatService.
        const result = await callWithBackoff(async () => {
          const model = buildModel(apiKey, modelName, maxOutputTokens);
          return model.generateContentStream(cappedPrompt);
        }, budget);

        const durationMs = Date.now() - start;
        // Log successful usage
        await ApiUsageLog.create({
          provider: 'gemini',
          model: modelName,
          endpoint,
          feature: feature || getFeatureFromEndpoint(endpoint),
          userId,
          durationMs,
          status: 'success',
        }).catch(() => {});

        return {
          stream: result.stream,
          modelUsed: modelName,
          attempts: budget.used,
        };
      } catch (err) {
        lastError = err;
        console.error(`[geminiService] Stream attempt failed on model ${modelName}:`, err.message);
        if (err instanceof AttemptCapError) break;
        if (!isRateLimitError(err)) {
          break;
        }
      }
    }
  }

  // FALLBACK TO GROQ IF GEMINI FAILS
  if (opts.isFallback) {
    const error = new Error(`All Gemini streaming models and keys exhausted. Last error: ${lastError?.message}`);
    error.statusCode = 503;
    throw error;
  }

  try {
    console.warn(`[geminiService] Gemini stream exhausted. Falling back to Groq stream...`);
    const { createChatCompletion } = require('../../config/groq');
    const groqResponseStream = await createChatCompletion(
      [{ role: 'user', content: cappedPrompt }],
      { stream: true, maxTokens: maxOutputTokens, isFallback: true, attemptBudget: budget }
    );
    const durationMs = Date.now() - start;

    // Log successful fallback usage
    await ApiUsageLog.create({
      provider: 'groq',
      model: GROQ_MAIN_MODEL,
      endpoint,
      feature: feature || getFeatureFromEndpoint(endpoint),
      userId,
      durationMs,
      status: 'success',
    }).catch(() => {});

    // Wrap Groq stream to match Gemini stream format
    async function* wrapGroqStream() {
      for await (const chunk of groqResponseStream) {
        const text = chunk.choices[0]?.delta?.content || '';
        yield {
          text: () => text
        };
      }
    }

    return {
      stream: wrapGroqStream(),
      modelUsed: 'groq',
      attempts: budget.used,
    };
  } catch (groqErr) {
    console.error(`[geminiService] Groq stream fallback failed:`, groqErr.message);
    lastError = groqErr;
  }

  const durationMs = Date.now() - start;
  // Log error usage
  await ApiUsageLog.create({
    provider: 'gemini',
    model: modelChain[0],
    endpoint,
    feature: feature || getFeatureFromEndpoint(endpoint),
    userId,
    durationMs,
    status: 'error',
    errorMessage: lastError?.message,
  }).catch(() => {});

  const error = new Error(`All Gemini and Groq streaming models and keys exhausted. Last error: ${lastError?.message}`);
  error.statusCode = 503;
  throw error;
};

module.exports = {
  generateWithFallback,
  generateStream,
  callWithBackoff,
  FLASH_MODEL,
  PRO_MODEL,
  getNextKey,
};
