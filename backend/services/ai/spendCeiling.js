const { logger } = require('../../utils/logger')
const ApiUsageLog = require('../../models/ApiUsageLog')

// Global daily AI spend ceiling, enforced before provider calls.
//
// Accounting basis: recorded tokens in ApiUsageLog for the current UTC
// day, priced at the operator-configured AI_COST_PER_1K_TOKENS_USD.
// Includes failed attempts and labelled token estimates where the provider
// returns no usage (embeddings, some streams). Usage rows survive account
// deletion anonymized (userId nulled), so deleting an account cannot erase
// same-day spend from this total. It is a ceiling on recorded spend, not a
// perfect meter: estimates can be off and a timed-out call may still bill
// server-side, so keep the ceiling below the real budget you can afford.
//
// Configuration:
// - DAILY_BUDGET_USD: the ceiling. Unset disables it; zero or negative is
//   rejected at startup (config/env.js) instead of silently disabling.
// - AI_COST_PER_1K_TOKENS_USD: price used to convert recorded tokens
//   to USD. Without it there is no honest way to price spend, so the
//   ceiling cannot be enforced. A rate of 0 is rejected at startup and
//   treated as not configured here: pricing every token at $0 would make
//   the ceiling a no-op that looks enforced. Set both to enforce. We do
//   not invent a token price. In production, missing either value logs a
//   loud startup warning (config/env.js) and a loud error here on first
//   AI use, so an unenforced ceiling is never silent.
//
// Race reduction: checks are serialized through a promise chain, and a
// passing check takes an in-process reservation for its estimated tokens.
// Parallel requests therefore see each other's in-flight spend instead of
// all passing against the same cached total. recordUsage releases the
// oldest reservation and folds the recorded tokens into the cached total
// when the usage row lands; a reservation whose usage never lands expires
// after RESERVATION_TTL_MS. This is atomic within one process only, which
// matches the documented single-instance deployment; it is not a
// cross-instance lock.
//
// Failure mode: when the ceiling is hit, or when spend cannot be
// verified because the accounting query fails, AI calls fail closed
// with a clear 503 instead of spending unchecked.

const CACHE_TTL_MS = 30000
const RESERVATION_TTL_MS = 5 * 60 * 1000
// Used when a caller gives no estimate: a mid-size generation. Callers
// that know their prompt size pass estimatedTokens instead.
const DEFAULT_RESERVATION_TOKENS = 4000
let cache = { checkedAt: 0, dayKey: null, recordedTokens: null }
let reservations = [] // { tokens, dayKey, expiresAt }
let checkQueue = Promise.resolve()
let warnedMissingRate = false
let warnedUnconfiguredProd = false

const utcDayStart = (now = new Date()) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))

const parseConfig = (env = process.env) => {
  const ceilingUsd = parseFloat(env.DAILY_BUDGET_USD)
  const ratePer1k = parseFloat(env.AI_COST_PER_1K_TOKENS_USD)
  return {
    ceilingUsd: Number.isFinite(ceilingUsd) && ceilingUsd > 0 ? ceilingUsd : null,
    // Rate 0 is not a price; reject it rather than pricing spend at $0.
    ratePer1k: Number.isFinite(ratePer1k) && ratePer1k > 0 ? ratePer1k : null,
  }
}

// Pure decision, exported for tests.
const evaluateSpend = ({ ceilingUsd, ratePer1k, recordedTokensToday }) => {
  if (ceilingUsd === null || !(ceilingUsd > 0)) {
    return { enforced: false, reason: 'ceiling-not-configured' }
  }
  if (ratePer1k === null || !(ratePer1k > 0)) {
    return { enforced: false, reason: 'rate-not-configured' }
  }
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

const pruneReservations = (nowMs = Date.now()) => {
  reservations = reservations.filter((r) => r.expiresAt > nowMs)
}

const inflightTokens = (dayKey) => {
  pruneReservations()
  return reservations
    .filter((r) => r.dayKey === dayKey)
    .reduce((sum, r) => sum + r.tokens, 0)
}

// Called by usageLog after a usage row is recorded: the recorded tokens
// replace one in-flight reservation in the effective total, so spend is
// neither double-counted nor dropped between reservation and recording.
const noteRecordedUsage = (tokensUsed) => {
  const tokens = Math.max(0, Number(tokensUsed) || 0)
  pruneReservations()
  if (reservations.length > 0) reservations.shift()
  const dayKey = utcDayStart().toISOString()
  if (cache.dayKey === dayKey && cache.recordedTokens !== null) {
    cache = { ...cache, recordedTokens: cache.recordedTokens + tokens }
  }
}

const runCheck = async (opts, ceilingUsd, ratePer1k) => {
  const now = opts.now || new Date()
  const dayKey = utcDayStart(now).toISOString()
  // The cached aggregate is only for real calls; injected env/aggregate
  // (tests) always read through. Reservations apply either way so the
  // race behaviour is testable.
  const useCache = !opts.aggregate && !opts.env && !opts.now

  let recordedTokensToday
  if (useCache && cache.recordedTokens !== null && cache.dayKey === dayKey &&
      Date.now() - cache.checkedAt < CACHE_TTL_MS) {
    recordedTokensToday = cache.recordedTokens
  } else {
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
    if (useCache) {
      cache = { checkedAt: Date.now(), dayKey, recordedTokens: recordedTokensToday }
    }
  }

  const effectiveTokens = recordedTokensToday + inflightTokens(dayKey)
  const result = evaluateSpend({ ceilingUsd, ratePer1k, recordedTokensToday: effectiveTokens })
  if (result.exceeded) throw ceilingError()

  const estimated = Number(opts.estimatedTokens)
  const reservedTokens = Number.isFinite(estimated) && estimated > 0
    ? Math.ceil(estimated)
    : DEFAULT_RESERVATION_TOKENS
  const reservation = {
    tokens: reservedTokens,
    dayKey,
    expiresAt: Date.now() + RESERVATION_TTL_MS,
  }
  reservations.push(reservation)
  let released = false
  return {
    ...result,
    recordedTokensToday,
    inflightTokens: effectiveTokens - recordedTokensToday,
    reservedTokens,
    // Idempotent early release for callers that abandon before any
    // provider call; normal completion releases via noteRecordedUsage.
    release: () => {
      if (released) return
      released = true
      reservations = reservations.filter((r) => r !== reservation)
    },
  }
}

// Throws a 503 when the ceiling is hit or spend cannot be verified.
// Checks are serialized so the reservation each passing check takes is
// visible to the next check: parallel requests cannot all pass against
// one stale cached total.
const assertWithinDailySpendCeiling = (opts = {}) => {
  const env = opts.env || process.env
  const { ceilingUsd, ratePer1k } = parseConfig(env)

  if (ceilingUsd === null || ratePer1k === null) {
    if (env.NODE_ENV === 'production' && !warnedUnconfiguredProd) {
      warnedUnconfiguredProd = true
      logger.error('spend_ceiling_log', { message: '[spendCeiling] WARNING: AI spend ceiling is NOT enforced in production. ' +
        'Set both DAILY_BUDGET_USD and a non-zero AI_COST_PER_1K_TOKENS_USD to enforce it. ' +
        'Until then, AI spend is bounded only by per-account quotas and provider keys.' })
    } else if (ceilingUsd !== null && ratePer1k === null && !warnedMissingRate) {
      warnedMissingRate = true
      logger.warn('spend_ceiling_log', { message: '[spendCeiling] DAILY_BUDGET_USD is set but AI_COST_PER_1K_TOKENS_USD is not ' +
        'set to a positive number, so the daily spend ceiling cannot be enforced. ' +
        'Set both to enforce it.' })
    }
    return Promise.resolve({
      enforced: false,
      reason: ceilingUsd === null ? 'ceiling-not-configured' : 'rate-not-configured',
    })
  }

  const run = checkQueue.then(() => runCheck(opts, ceilingUsd, ratePer1k))
  // Keep the queue alive across failures; each caller still sees its own.
  checkQueue = run.catch(() => {})
  return run
}

// Test-only state reset so reservation behaviour can be exercised in
// isolation within one process.
const _resetSpendCeilingStateForTests = () => {
  cache = { checkedAt: 0, dayKey: null, recordedTokens: null }
  reservations = []
  checkQueue = Promise.resolve()
  warnedMissingRate = false
  warnedUnconfiguredProd = false
}

module.exports = {
  assertWithinDailySpendCeiling,
  evaluateSpend,
  parseConfig,
  noteRecordedUsage,
  utcDayStart,
  _resetSpendCeilingStateForTests,
}
