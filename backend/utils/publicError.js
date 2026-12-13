// The one place that decides what an error may say to a client.
// Provider errors carry raw upstream messages (quota details, model
// names, sometimes request fragments); those belong in server logs,
// never in an HTTP or SSE response. Client-safe errors are the ones
// the app raised deliberately for the user: sub-500 status codes
// (validation, auth, not found) plus a small allowlist of 503s whose
// message was written for users (spend ceiling, attempt cap, stream
// idle timeout).

const GENERIC_MESSAGE = 'Something went wrong. Please try again in a moment.'

const USER_FACING_CODES = new Set([
  'AI_DAILY_SPEND_CEILING',
  'AI_SSE_IDLE_TIMEOUT',
])
const USER_FACING_NAMES = new Set(['AttemptCapError'])

const isUserFacing = (err) => Boolean(err) && (
  USER_FACING_CODES.has(err.code)
  || USER_FACING_NAMES.has(err.name)
  || (Number.isInteger(err.statusCode) && err.statusCode >= 400 && err.statusCode < 500)
)

const publicErrorMessage = (err, fallback = GENERIC_MESSAGE) => {
  if (!err || typeof err.message !== 'string' || !err.message.trim()) return fallback
  return isUserFacing(err) ? err.message : fallback
}

module.exports = { publicErrorMessage, isUserFacing, GENERIC_MESSAGE }
