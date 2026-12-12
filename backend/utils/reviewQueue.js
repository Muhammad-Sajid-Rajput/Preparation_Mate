// Daily review queue from real topic data only: mastery, attempts,
// and the last scored attempt. The intervals below are this app's
// scheduling rule, stated plainly in the UI. They are not presented
// as a scientific forgetting model.
//
// Rule: weaker topics come back sooner.
//   mastery below 40: every 1 day
//   mastery 40 to 59: every 2 days
//   mastery 60 to 79: every 4 days
//   mastery 80 plus:  every 7 days
const intervalDaysFor = (mastery) => {
  if (mastery < 40) return 1
  if (mastery < 60) return 2
  if (mastery < 80) return 4
  return 7
}

const buildReviewQueue = (topics, now = new Date(), limit = 5) => {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const queue = []

  for (const topic of topics || []) {
    if (!topic || !topic.name || !(topic.attempts > 0)) continue
    const mastery = Math.round(topic.mastery || 0)
    const interval = intervalDaysFor(mastery)
    const last = topic.lastAttemptAt ? new Date(topic.lastAttemptAt) : null
    if (!last || Number.isNaN(last.getTime())) continue
    const lastDay = Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), last.getUTCDate())
    const daysSince = Math.floor((today - lastDay) / 86400000)
    if (daysSince < interval) continue

    const reasons = []
    if (mastery < 60) reasons.push(`Mastery is ${mastery}% (${topic.correct || 0} of ${topic.attempts} correct)`)
    else reasons.push(`Mastery is ${mastery}% (${topic.correct || 0} of ${topic.attempts} correct), due for a refresher`)
    reasons.push(daysSince === 1
      ? 'Last practiced yesterday'
      : `Last practiced ${daysSince} days ago`)
    if (typeof topic.lastScore === 'number') {
      reasons.push(`Last score on this topic was ${Math.round(topic.lastScore)}%`)
    }

    queue.push({
      topic: topic.name,
      noteId: topic.noteId || null,
      mastery,
      attempts: topic.attempts,
      correct: topic.correct || 0,
      lastAttemptAt: last.toISOString(),
      lastScore: typeof topic.lastScore === 'number' ? Math.round(topic.lastScore) : null,
      daysSince,
      intervalDays: interval,
      overdueBy: daysSince - interval,
      reasons,
    })
  }

  return queue
    .sort((a, b) => (b.overdueBy - a.overdueBy) || (a.mastery - b.mastery))
    .slice(0, limit)
}

module.exports = { intervalDaysFor, buildReviewQueue }
