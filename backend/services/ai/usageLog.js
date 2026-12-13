const { logger } = require('../../utils/logger')
const ApiUsageLog = require('../../models/ApiUsageLog')
const { noteRecordedUsage } = require('./spendCeiling')

// Honest AI usage accounting, shared by every provider path.
//
// Rules:
// - One row per provider attempt that reached the provider, success or
//   failure, attributed to the model that actually ran (never the
//   first model in a chain or a hardcoded default).
// - tokensUsed is the provider-reported total when the provider
//   returns one. When it does not (embeddings, some streams, failed
//   attempts that may still bill prompt tokens), tokensUsed is an
//   estimate from character counts and tokensEstimated is true, so
//   the spend ceiling can label it as such.
// - Logging never breaks the request it accounts for, but a failed
//   log write is warned about instead of swallowed silently.

const estimateTokens = (text) => {
  const chars = typeof text === 'string' ? text.length : String(text ?? '').length
  return chars === 0 ? 0 : Math.max(1, Math.ceil(chars / 4))
}

// Normalize provider usage shapes into one record. Returns null when
// the provider reported nothing usable.
const normalizeUsage = (usage) => {
  if (!usage || typeof usage !== 'object') return null
  // Gemini usageMetadata
  if (typeof usage.totalTokenCount === 'number') {
    return {
      tokensUsed: usage.totalTokenCount,
      promptTokens: typeof usage.promptTokenCount === 'number' ? usage.promptTokenCount : null,
      completionTokens: typeof usage.candidatesTokenCount === 'number' ? usage.candidatesTokenCount : null,
      tokensEstimated: false,
    }
  }
  // Groq / OpenAI-style usage
  if (typeof usage.total_tokens === 'number') {
    return {
      tokensUsed: usage.total_tokens,
      promptTokens: typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : null,
      completionTokens: typeof usage.completion_tokens === 'number' ? usage.completion_tokens : null,
      tokensEstimated: false,
    }
  }
  return null
}

// Provider usage when available, otherwise a labelled estimate from
// the prompt (and output, when known) character counts.
const usageOrEstimate = (usage, promptText, outputText) => {
  const reported = normalizeUsage(usage)
  if (reported) return reported
  const promptTokens = estimateTokens(promptText)
  const completionTokens = outputText ? estimateTokens(outputText) : 0
  return {
    tokensUsed: promptTokens + completionTokens,
    promptTokens,
    completionTokens: outputText ? completionTokens : null,
    tokensEstimated: true,
  }
}

const recordUsage = async ({
  provider, model, endpoint, feature, userId,
  usage, promptText, outputText,
  durationMs, status, errorMessage, attempts,
}) => {
  const tokens = usageOrEstimate(usage, promptText, outputText)
  try {
    await ApiUsageLog.create({
      provider,
      model: model || null,
      endpoint: endpoint || '/ai/unknown',
      feature: feature || null,
      userId: userId || null,
      tokensUsed: tokens.tokensUsed,
      promptTokens: tokens.promptTokens,
      completionTokens: tokens.completionTokens,
      tokensEstimated: tokens.tokensEstimated,
      attempts: typeof attempts === 'number' ? attempts : 1,
      durationMs: Math.max(0, Math.round(durationMs || 0)),
      status,
      errorMessage: errorMessage ? String(errorMessage).slice(0, 500) : undefined,
    })
    // The recorded row now counts toward the spend ceiling; swap the
    // in-flight reservation for it so parallel checks stay accurate.
    noteRecordedUsage(tokens.tokensUsed)
  } catch (err) {
    logger.warn('usage_log_log', { message: '[usageLog] Failed to record AI usage:', error: err.message })
  }
  return tokens
}

module.exports = { estimateTokens, normalizeUsage, usageOrEstimate, recordUsage }
