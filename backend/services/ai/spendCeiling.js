const ApiUsageLog = require('../../models/ApiUsageLog')

// Global daily AI spend ceiling, enforced before provider calls.
//
// Accounting basis: recorded tokens in ApiUsageLog for the current UTC
// day, priced at the operator-configured AI_COST_PER_1K_TOKENS_USD.
// This is the same accounting the admin dashboard shows, including
// failed attempts and labelled token estimates where the provider
// returns no usage (embeddings, some streams). It is a ceiling on
// recorded spend, not a perfect meter: estimates can be off and a
// timed-out call may still bill server-side, so keep the ceiling
// below the real budget you can afford.
//
// Configuration:
// - DAILY_BUDGET_USD: the ceiling. Unset or non-positive disables it.
// - AI_COST_PER_1K_TOKENS_USD: price used to convert recorded tokens
//   to USD. Without it there is no honest way to price spend, so the
//   ceiling cannot be enforced and a warning is logged once. Set both
//   to enforce. We do not invent a token price.
//
// Failure mode: when the ceiling is hit, or when spend cannot be
// verified because the accounting query fails, AI calls fail closed
// with a clear 503 instead of spending unchecked.

const CACHE_TTL_MS = 30000
let cache = { checkedAt: 0, dayKey: null, result: null }
let warnedMissingRate = false

const utcDayStart = (now = new Date()) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))

const parseConfig = (env = process.env) => {
  const ceilingUsd = parseFloat(env.DAILY_BUDGET_USD)
  const ratePer1k = parseFloat(env.AI_COST_PER_1K_TOKENS_USD)
  return {
    ceilingUsd: Number.isFinite(ceilingUsd) && ceilingUsd > 0 ? ceilingUsd : null,
    ratePer1k: Number.isFinite(ratePer1k) && ratePer1k >= 0 ? ratePer1k : null,
  }
}

// Pure decision, exported for tests.
const evaluateSpend = ({ ceilingUsd, ratePer1k, recordedTokensToday }) => {
  if (ceilingUsd === null) return { enforced: false, reason: 'ceiling-not-configured' }
  if (ratePer1k === null) return { enforced: false, reason: 'rate-not-configured' }
  const spentUsd = (Math.max(0, recordedTokensToday || 0) / 1000) * ratePer1k
  return {
    enforced: true,
    ceilingUsd,
    spentUsd,
    exceeded: spentUsd >= ceilingUsd,
  }
}

const ceilingError = () => {
  const err = new Error(
    'Daily AI spend ceiling reached. AI features are paused until tomorrow (UTC). Please try again later.'
  )
  err.statusCode = 503
  err.code = 'AI_DAILY_SPEND_CEILING'
  return err
}

const defaultAggregate = async (since) => {
  const rows = await ApiUsageLog.aggregate([
    { $match: { createdAt: { $gte: since } } },
    { $group: { _id: null, tokens: { $sum: { $ifNull: ['$tokensUsed', 0] } } } },
  ])
  return rows[0]?.tokens || 0
}

// Throws a 503 when the ceiling is hit or spend cannot be verified.
// The check is cached briefly so a batch (for example embedding many
// chunks of one note) does not run an aggregate per provider call.
const assertWithinDailySpendCeiling = async (opts = {}) => {
  const env = opts.env || process.env
  const now = opts.now || new Date()
  const { ceilingUsd, ratePer1k } = parseConfig(env)

  if (ceilingUsd === null) return { enforced: false, reason: 'ceiling-not-configured' }
  if (ratePer1k === null) {
    if (!warnedMissingRate) {
      warnedMissingRate = true
      console.warn(
        '[spendCeiling] DAILY_BUDGET_USD is set but AI_COST_PER_1K_TOKENS_USD is not, ' +
        'so the daily spend ceiling cannot be enforced. Set both to enforce it.'
      )
    }
    return { enforced: false, reason: 'rate-not-configured' }
  }

  const dayKey = utcDayStart(now).toISOString()
  const useCache = !opts.aggregate && !opts.env && !opts.now
  if (useCache && cache.result && cache.dayKey === dayKey &&
      Date.now() - cache.checkedAt < CACHE_TTL_MS) {
    if (cache.result.exceeded) throw ceilingError()
    return cache.result
  }

  let recordedTokensToday
  try {
    recordedTokensToday = await (opts.aggregate || defaultAggregate)(utcDayStart(now))
  } catch (err) {
    // Fail closed: unverifiable spend must not mean unlimited spend.
    const wrapped = new Error(
      'AI spend could not be verified, so AI features are temporarily paused. Please try again in a moment.'
    )
    wrapped.statusCode = 503
    wrapped.code = 'AI_SPEND_UNVERIFIED'
    wrapped.cause = err
    throw wrapped
  }

  const result = evaluateSpend({ ceilingUsd, ratePer1k, recordedTokensToday })
  if (useCache) cache = { checkedAt: Date.now(), dayKey, result }
  if (result.exceeded) throw ceilingError()
  return result
}

const _resetCacheForTests = () => {
  cache = { checkedAt: 0, dayKey: null, result: null }
  warnedMissingRate = false
}

module.exports = {
  assertWithinDailySpendCeiling,
  evaluateSpend,
  parseConfig,
  utcDayStart,
  _resetCacheForTests,
}
