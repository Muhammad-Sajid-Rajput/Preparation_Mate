const { logger } = require('../utils/logger')
const { publicErrorMessage } = require('../utils/publicError')
const { alertError } = require('../utils/errorAlerts')

// Central error handler. Two rules beyond status mapping:
// - If headers are already sent (an SSE stream that failed midway,
//   a partially written response), a JSON error body cannot follow.
//   Log and close the response instead of throwing
//   ERR_HTTP_HEADERS_SENT inside the handler and masking the
//   original error.
// - Provider/internal messages never reach the client. Sub-500
//   errors the app raised for the user keep their message; 5xx is
//   generic except the allowlisted user-facing 503s (spend ceiling
//   and friends, see utils/publicError). The full error, redacted,
//   goes to the structured log. Provider attempts already record
//   their own ApiUsageLog rows in the provider layer, so nothing is
//   logged to the database here (that branch was dead and would
//   have double-counted).
const errorHandler = (err, req, res, _next) => {
  let status = err.statusCode || 500
  let message = err.message || 'Internal server error'

  if (err.name === 'CastError') { status = 400; message = 'Invalid id' }
  else if (err.name === 'ValidationError') { status = 400; message = 'Invalid data' }
  else if (err.code === 11000) { status = 409; message = 'Already exists' }
  else if (err.name === 'TokenExpiredError' || err.name === 'JsonWebTokenError') {
    status = 401; message = 'Session expired'
  } else if (err.type === 'entity.too.large') {
    status = 413; message = 'Request body too large'
  } else if (err.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    status = 400; message = 'Invalid JSON body'
  } else if (status >= 500) {
    message = publicErrorMessage(err, 'Internal server error')
  }

  logger[status >= 500 ? 'error' : 'warn']('http_error', {
    status,
    method: req.method,
    path: req.path,
    error: err,
  })

  // Owner alert for server errors only. Fire and forget: alerting
  // is throttled and capped in utils/errorAlerts and never throws,
  // so it cannot delay or break the error response.
  if (status >= 500) {
    alertError({
      source: 'backend',
      error: err,
      method: req.method,
      path: req.path,
      status,
    }).catch(() => {})
  }

  if (res.headersSent) {
    if (!res.writableEnded) res.end()
    return
  }
  res.status(status).json({ success: false, error: message })
}

module.exports = errorHandler
