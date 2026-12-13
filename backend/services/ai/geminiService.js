const { logger } = require('../../utils/logger')
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { recordUsage } = require('./usageLog');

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
const callWithBackoff = async (fn, budget, maxRetries = 3, initialDelay = 1000, onAttemptError = null) => {
  let attempt = 0;
  while (attempt < maxRetries) {
    budget.consume();
    try {
      return await withTimeout(fn(), AI_CALL_TIMEOUT_MS);
    } catch (err) {
      attempt++;
      // Every failed provider attempt is accounted by the caller:
      // retries and key rotation are real spend, not free.
      if (onAttemptError && !(err instanceof AttemptCapError)) {
        await onAttemptError(err).catch(() => {});
      }
      if (err instanceof AttemptCapError) throw err;
      if (attempt >= maxRetries || !isRateLimitError(err) || budget.exhausted) {
        throw err;
      }
      const delay = Math.min(initialDelay * Math.pow(2, attempt), 8000);
      logger.warn('gemini_service_log', { message: `[geminiService] Rate limited. Retrying in ${delay}ms... (Attempt ${attempt}/${maxRetries})` });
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
  const cappedPrompt = capPrompt(prompt);
  const maxOutputTokens = clampMaxOutputTokens(opts.maxOutputTokens);
  // Reserve the estimated prompt + output tokens against the ceiling so
  // parallel calls see each other's in-flight spend.
  await assertWithinDailySpendCeiling({
    estimatedTokens: Math.ceil(cappedPrompt.length / 4) + maxOutputTokens,
  });
  const budget = opts.attemptBudget || createAttemptBudget();
  // Deduped: planner override defaults to flash, so the old chain was
  // [flash, pro, flash] and retried flash with every key twice.
  const modelChain = dedupeChain(modelOverride
    ? [modelOverride, PRO_MODEL, FLASH_MODEL]
    : (forceQuality ? [PRO_MODEL, FLASH_MODEL] : [FLASH_MODEL, PRO_MODEL]));

  let lastError = null;
  const start = Date.now();
  const featureName = feature || getFeatureFromEndpoint(endpoint);
  const logAttempt = (modelName, status, extra = {}) => recordUsage({
    provider: extra.provider || 'gemini',
    model: modelName,
    endpoint,
    feature: featureName,
    userId,
    promptText: cappedPrompt,
    durationMs: Date.now() - start,
    status,
    ...extra,
  });

  for (const modelName of modelChain) {
    let keyAttempts = 0;
    while (keyAttempts < apiKeys.length && !budget.exhausted) {
      keyAttempts++;
      const apiKey = getNextKey();

      try {
        const result = await callWithBackoff(async () => {
          const model = buildModel(apiKey, modelName, maxOutputTokens);
          return model.generateContent(cappedPrompt);
        }, budget, 3, 1000, (err) => logAttempt(modelName, 'error', { errorMessage: err.message }));

        const text = result.response.text();
        const tokens = await logAttempt(modelName, 'success', {
          usage: result.response.usageMetadata,
          outputText: text,
        });

        return {
          text,
          modelUsed: modelName,
          attempts: budget.used,
          tokensUsed: tokens.tokensUsed,
          tokensEstimated: tokens.tokensEstimated,
        };
      } catch (err) {
        lastError = err;
        logger.error('gemini_service_log', { message: `[geminiService] Attempt failed on model ${modelName}:`, error: err.message });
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
    logger.warn('gemini_service_log', { message: `[geminiService] Gemini exhausted. Falling back to Groq Llama model...` });
    const { createChatCompletion, MODEL: GROQ_MODEL } = require('../../config/groq');
    const groqResponse = await createChatCompletion(
      [{ role: 'user', content: cappedPrompt }],
      { maxTokens: maxOutputTokens, isFallback: true, attemptBudget: budget,
        usageContext: { endpoint, feature: featureName, userId } }
    );
    const text = groqResponse.choices[0].message.content;
    // Attribute to the model Groq actually ran, which may be its
    // fallback model, not the configured main model.
    const actualModel = groqResponse.modelUsed || groqResponse.model || GROQ_MODEL;
    const tokens = await logAttempt(actualModel, 'success', {
      provider: 'groq', usage: groqResponse.usage, outputText: text,
    });

    return {
      text,
      modelUsed: actualModel,
      attempts: budget.used,
      tokensUsed: tokens.tokensUsed,
      tokensEstimated: tokens.tokensEstimated,
    };
  } catch (groqErr) {
    logger.error('gemini_service_log', { message: `[geminiService] Groq fallback failed:`, error: groqErr.message });
    lastError = groqErr;
  }

  // No extra summary error row: every failed attempt above already
  // recorded its own row with the model that actually ran.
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
  const cappedPrompt = capPrompt(prompt);
  const maxOutputTokens = clampMaxOutputTokens(opts.maxOutputTokens);
  // Reserve the estimated prompt + output tokens against the ceiling so
  // parallel calls see each other's in-flight spend.
  await assertWithinDailySpendCeiling({
    estimatedTokens: Math.ceil(cappedPrompt.length / 4) + maxOutputTokens,
  });
  const budget = opts.attemptBudget || createAttemptBudget();
  const modelChain = dedupeChain(forceQuality ? [PRO_MODEL, FLASH_MODEL] : [FLASH_MODEL, PRO_MODEL]);
  const featureName = feature || getFeatureFromEndpoint(endpoint);
  const start = Date.now();
  const logAttempt = (modelName, status, extra = {}) => recordUsage({
    provider: extra.provider || 'gemini',
    model: modelName,
    endpoint,
    feature: featureName,
    userId,
    promptText: cappedPrompt,
    durationMs: Date.now() - start,
    status,
    ...extra,
  });

  let lastError = null;

  for (const modelName of modelChain) {
    let keyAttempts = 0;
    while (keyAttempts < apiKeys.length && !budget.exhausted) {
      // Caller went away before this attempt: do not start new
      // provider work nobody will read.
      if (opts.signal?.aborted) {
        throw Object.assign(new Error('Request aborted'), { code: 'AI_ABORTED' });
      }
      keyAttempts++;
      const apiKey = getNextKey();

      try {
        // Timeout bounds stream creation (first response). Idle time
        // between chunks is bounded by the SSE layer in chatService.
        const result = await callWithBackoff(async () => {
          const model = buildModel(apiKey, modelName, maxOutputTokens);
          return model.generateContentStream(cappedPrompt);
        }, budget, 3, 1000, (err) => logAttempt(modelName, 'error', { errorMessage: err.message }));

        // Usage is only known when the stream ends (final chunk
        // carries usageMetadata), so the success row is written then,
        // with provider tokens when present and a labelled estimate
        // otherwise. A mid-stream failure records an error row.
        async function* trackedStream() {
          let outputText = '';
          let usage = null;
          let logged = false;
          try {
            for await (const chunk of result.stream) {
              if (chunk.usageMetadata) usage = chunk.usageMetadata;
              try { outputText += chunk.text(); } catch { /* empty chunk */ }
              yield chunk;
            }
            await logAttempt(modelName, 'success', { usage, outputText });
            logged = true;
          } catch (err) {
            await logAttempt(modelName, 'error', { usage, outputText, errorMessage: err.message });
            logged = true;
            throw err;
          } finally {
            // Consumer abandoned the stream (client disconnect or
            // idle timeout): record the partial spend exactly once
            // instead of undercounting it. The Gemini SDK has no
            // AbortSignal, so stopping consumption is the strongest
            // stop available; the provider may still finish
            // server-side, which this row now accounts for.
            if (!logged) {
              await logAttempt(modelName, 'error', {
                usage, outputText,
                errorMessage: 'Stream abandoned before completion',
              }).catch(() => {});
            }
          }
        }

        return {
          stream: trackedStream(),
          modelUsed: modelName,
          attempts: budget.used,
        };
      } catch (err) {
        lastError = err;
        logger.error('gemini_service_log', { message: `[geminiService] Stream attempt failed on model ${modelName}:`, error: err.message });
        if (err instanceof AttemptCapError) break;
        if (!isRateLimitError(err)) {
          break;
        }
      }
    }
  }

  // FALLBACK TO GROQ IF GEMINI FAILS (never for a caller that left)
  if (opts.signal?.aborted) {
    throw lastError || Object.assign(new Error('Request aborted'), { code: 'AI_ABORTED' });
  }
  if (opts.isFallback) {
    const error = new Error(`All Gemini streaming models and keys exhausted. Last error: ${lastError?.message}`);
    error.statusCode = 503;
    throw error;
  }

  try {
    logger.warn('gemini_service_log', { message: `[geminiService] Gemini stream exhausted. Falling back to Groq stream...` });
    const { createChatCompletion } = require('../../config/groq');
    // Groq logs its own stream row (actual model, usage when the
    // provider returns it) via usageContext, so no row is written here.
    const groqResponseStream = await createChatCompletion(
      [{ role: 'user', content: cappedPrompt }],
      { stream: true, maxTokens: maxOutputTokens, isFallback: true, attemptBudget: budget,
        usageContext: { endpoint, feature: featureName, userId }, signal: opts.signal }
    );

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
      modelUsed: groqResponseStream.modelUsed || GROQ_MAIN_MODEL,
      attempts: budget.used,
    };
  } catch (groqErr) {
    logger.error('gemini_service_log', { message: `[geminiService] Groq stream fallback failed:`, error: groqErr.message });
    lastError = groqErr;
  }

  // Failed attempts already recorded their own rows above.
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
