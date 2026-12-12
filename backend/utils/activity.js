// Real activity days only. Dates are UTC calendar days (YYYY-MM-DD),
// matching the streak and quota day boundary used across the backend.
const utcDateString = (date) => date.toISOString().split('T')[0]

const lastSevenDays = (activityDays, now = new Date()) => {
  const active = new Set(Array.isArray(activityDays) ? activityDays : [])
  const days = []
  for (let offset = 6; offset >= 0; offset -= 1) {
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - offset))
    const date = utcDateString(day)
    days.push({ date, active: active.has(date) })
  }
  return days
}

const withActivity = (payload) => ({
  ...payload,
  last7Days: lastSevenDays(payload.activityDays),
})

module.exports = { utcDateString, lastSevenDays, withActivity }
