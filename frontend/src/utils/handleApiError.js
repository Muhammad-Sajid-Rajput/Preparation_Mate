// A client timeout is not a connection failure: the request reached
// the server and the work may still complete there. Saying "check
// your internet and try again" invites a duplicate generation, plan,
// or upload (and a second quota spend), so timeouts get their own
// honest message and callers name where to check first.
export const isTimeoutError = (error) =>
  error?.code === 'ECONNABORTED' || error?.code === 'ETIMEDOUT'
  || /timeout/i.test(error?.message || '')

export const operationErrorMessage = (error, timeoutMessage) =>
  isTimeoutError(error) ? timeoutMessage : handleApiError(error).message

export const handleApiError = (error) => {
  if (isTimeoutError(error)) {
    return {
      message: 'This took longer than expected and may still finish on the server. Check before trying again so you do not create a duplicate.',
      status: 0,
      field: null,
      code: 'TIMEOUT',
    }
  }
  if (error.response) {
    return {
      message: error.response.data?.error || error.response.data?.message
               || 'Something went wrong. Please try again.',
      status:  error.response.status,
      field:   error.response.data?.field   || null,
      code:    error.response.data?.code    || null,
    }
  }
  if (error.request) {
    return {
      message: 'Connection failed. Check your internet connection.',
      status:  0,
      field:   null,
      code:    'NETWORK_ERROR',
    }
  }
  return {
    message: error.message || 'An unexpected error occurred.',
    status:  -1,
    field:   null,
    code:    'UNKNOWN_ERROR',
  }
}
