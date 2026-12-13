// Shared pagination parsing: page >= 1, limit clamped to [1, maxLimit],
// and skip capped so a huge page number cannot force Mongo to walk an
// unbounded offset. Pages past the cap return the capped page window;
// list endpoints are for browsing recent items, exports do not paginate.
const MAX_SKIP = 100000
function parsePagination(query = {}, defaultLimit = 50, maxLimit = 100) {
  const rawLimit = parseInt(query.limit, 10) || defaultLimit
  const limit = Math.min(maxLimit, Math.max(1, rawLimit))
  const maxPage = Math.floor(MAX_SKIP / limit) + 1
  const page = Math.min(maxPage, Math.max(1, parseInt(query.page, 10) || 1))
  return { page, limit, skip: Math.min(MAX_SKIP, (page - 1) * limit) }
}
module.exports = { parsePagination, MAX_SKIP }
