// Authenticated API responses carry private, mutable account data.
// Without an explicit directive, Express sends an ETag and browsers
// heuristically cache GET responses and revalidate with 304s, so a
// list fetched right after a delete can render the deleted row until
// the next refresh. no-store forbids storing the response at all.
const noStore = (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  next()
}

module.exports = noStore
