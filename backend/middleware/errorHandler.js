const ApiUsageLog = require('../models/ApiUsageLog')

const errorHandler = async (err, req, res, next) => {
  console.error(err)

  if (err.provider) {
    await ApiUsageLog.create({
      provider:     err.provider,
      endpoint:     req.path,
      userId:       req.user?._id || null,
      durationMs:   err.durationMs || 0,
      status:       'error',
      errorMessage: err.message,
    }).catch(() => {})
  }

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
  }

  // Never leak internal error details to clients.
  if (status >= 500) message = 'Internal server error'
  res.status(status).json({ success: false, error: message })
}

module.exports = errorHandler
