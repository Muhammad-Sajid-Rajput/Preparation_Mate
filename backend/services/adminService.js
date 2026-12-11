const User           = require('../models/User')
const Note           = require('../models/Note')
const Quiz           = require('../models/Quiz')
const StudyPlan      = require('../models/StudyPlan')
const ResumeReview   = require('../models/ResumeReview')
const ApiUsageLog    = require('../models/ApiUsageLog')

exports.getMetrics = async () => {
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  const [
    totalUsers, activeUsers7d, newToday,
    totalNotes, totalQuizzes, totalPlans, totalResumes,
    totalChats,
  ] = await Promise.all([
    User.countDocuments(),
    User.countDocuments({ lastActiveDate: { $gte: new Date(Date.now() - 7 * 86400000) } }),
    User.countDocuments({ createdAt: { $gte: today } }),
    Note.countDocuments(),
    Quiz.countDocuments(),
    StudyPlan.countDocuments(),
    ResumeReview.countDocuments(),
    ApiUsageLog.countDocuments({ endpoint: { $regex: '/chat' } }),
  ])

  return {
    totalUsers, activeUsers7d, newToday,
    totalNotes, totalQuizzes, totalPlans,
    totalResumes, totalChats,
  }
}

exports.getApiUsage = async (days) => {
  const windowDays = Math.min(90, Math.max(1, parseInt(days, 10) || 7))
  const since = new Date(Date.now() - windowDays * 86400000)
  // The daily budget percentage is about today (UTC, the same day the
  // spend ceiling enforces), not the whole reporting window: dividing
  // a multi-day cost by a daily budget overstated usage by days x.
  const now = new Date()
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))

  const [logs, todayRows] = await Promise.all([
    ApiUsageLog.aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $group: {
        _id:           { provider: '$provider', model: '$model' },
        calls:         { $sum: 1 },
        failedCalls:   { $sum: { $cond: [{ $eq: ['$status', 'error'] }, 1, 0] } },
        totalDurationMs: { $sum: '$durationMs' },
        totalTokens:   { $sum: { $ifNull: ['$tokensUsed', 0] } },
        tokenRecordedCalls: { $sum: { $cond: [{ $isNumber: '$tokensUsed' }, 1, 0] } },
        estimatedTokenCalls: { $sum: { $cond: [{ $eq: ['$tokensEstimated', true] }, 1, 0] } },
      }},
    ]),
    ApiUsageLog.aggregate([
      { $match: { createdAt: { $gte: todayStart } } },
      { $group: { _id: null, tokens: { $sum: { $ifNull: ['$tokensUsed', 0] } } } },
    ]),
  ])

  const totalCalls = logs.reduce((s, l) => s + l.calls, 0)
  const failedCalls = logs.reduce((s, l) => s + (l.failedCalls || 0), 0)
  const totalDurationMs = logs.reduce((s, l) => s + l.totalDurationMs, 0)
  const totalTokens = logs.reduce((s, l) => s + l.totalTokens, 0)
  const tokenRecordedCalls = logs.reduce((s, l) => s + l.tokenRecordedCalls, 0)
  const estimatedTokenCalls = logs.reduce((s, l) => s + (l.estimatedTokenCalls || 0), 0)
  const todayTokens = todayRows[0]?.tokens || 0
  const avgResponseMs = totalCalls ? totalDurationMs / totalCalls : 0

  // Cost is an estimate from recorded tokens (some of them estimated
  // themselves) at an operator-configured rate. Without a configured
  // rate or budget we report no figure at all instead of inventing one.
  const ratePer1k = parseFloat(process.env.AI_COST_PER_1K_TOKENS_USD)
  const hasRate = Number.isFinite(ratePer1k) && ratePer1k >= 0
  const dailyBudgetValue = parseFloat(process.env.DAILY_BUDGET_USD)
  const hasBudget = Number.isFinite(dailyBudgetValue) && dailyBudgetValue > 0
  const estimatedCostValue = hasRate ? (totalTokens / 1000) * ratePer1k : null
  const todayEstimatedCostValue = hasRate ? (todayTokens / 1000) * ratePer1k : null
  const budgetUsedPct = hasRate && hasBudget
    ? Math.min(100, Math.round((todayEstimatedCostValue / dailyBudgetValue) * 100))
    : null

  return {
    windowDays,
    totalCalls,
    failedCalls,
    totalTokens,
    tokenRecordedCalls,
    estimatedTokenCalls,
    unrecordedTokenCalls: totalCalls - tokenRecordedCalls,
    estimatedCost: hasRate ? `$${estimatedCostValue.toFixed(2)}` : null,
    estimatedCostUsd: estimatedCostValue,
    costIsEstimate: true,
    costBasis: hasRate
      ? `Estimate from recorded tokens (${estimatedTokenCalls} of ${totalCalls} calls estimated) at $${ratePer1k} per 1k tokens`
      : 'Not configured: set AI_COST_PER_1K_TOKENS_USD',
    todayTokens,
    todayEstimatedCost: hasRate ? `$${todayEstimatedCostValue.toFixed(2)}` : null,
    dailyBudget: hasBudget ? `$${dailyBudgetValue}` : null,
    budgetWindow: 'today (UTC)',
    budgetUsedPct,
    avgResponseMs: `${(avgResponseMs / 1000).toFixed(1)}s`,
    providers: logs.map(l => ({
      name: l._id.provider,
      model: l._id.model,
      calls: l.calls,
      failedCalls: l.failedCalls || 0,
      tokens: l.totalTokens,
      pct: totalCalls ? Math.round((l.calls / totalCalls) * 100) : 0,
    })),
  }
}

exports.getErrorLogs = async (page, limit) => {
  const [logs, total] = await Promise.all([
    ApiUsageLog.find({ status: 'error' })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    ApiUsageLog.countDocuments({ status: 'error' }),
  ])
  return { logs, total, page }
}
