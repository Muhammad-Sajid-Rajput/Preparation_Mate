// Small in-process concurrency bounds. The backend runs as a single
// instance (documented deploy constraint), so these caps are real for
// the work they guard: note processing, manual vector scans, and
// account-deletion fan-out. They are not a substitute for a job queue
// if the backend ever scales past one instance.

// FIFO limiter: at most `limit` functions run at once, the rest wait
// in arrival order. Returns run(fn) plus live counts for tests/logs.
const createLimiter = (limit) => {
  const max = Math.max(1, Math.floor(limit) || 1)
  let active = 0
  const queue = []
  const pump = () => {
    while (active < max && queue.length > 0) {
      const job = queue.shift()
      active++
      Promise.resolve()
        .then(job.fn)
        .then(job.resolve, job.reject)
        .finally(() => { active--; pump() })
    }
  }
  const run = (fn) => new Promise((resolve, reject) => {
    queue.push({ fn, resolve, reject })
    pump()
  })
  return {
    run,
    get active() { return active },
    get queued() { return queue.length },
    get limit() { return max },
  }
}

// Map with a concurrency bound, preserving input order in the result.
// Rejections propagate like Promise.all; use allSettled-style wrappers
// at the call site when partial failure is acceptable.
const mapWithConcurrency = async (items, limit, fn) => {
  const list = Array.isArray(items) ? items : []
  const limiter = createLimiter(limit)
  return Promise.all(list.map((item, index) => limiter.run(() => fn(item, index))))
}

module.exports = { createLimiter, mapWithConcurrency }
