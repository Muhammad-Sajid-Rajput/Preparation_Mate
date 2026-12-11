// Shared pagination parsing: page >= 1, limit clamped to [1, maxLimit].
function parsePagination(query = {}, defaultLimit = 50, maxLimit = 100) {
  const page = Math.max(1, parseInt(query.page, 10) || 1)
  const rawLimit = parseInt(query.limit, 10) || defaultLimit
  const limit = Math.min(maxLimit, Math.max(1, rawLimit))
  return { page, limit, skip: (page - 1) * limit }
}
module.exports = { parsePagination }
