const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

// Chunk 4 (deep scan P1 8/10/11/12/13 + related P2): planner and
// note integrity, bounded manual vector fallback, stream abort and
// abandonment usage, account deletion ordering, storage timeouts and
// publicId stripping, model/index hardening.

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8')
const { createLimiter, mapWithConcurrency } = require('../utils/concurrency')

test('concurrency limiter caps active work and runs queued jobs in order', async () => {
  const limiter = createLimiter(2)
  let active = 0
  let peak = 0
  const order = []
  const job = (n) => limiter.run(async () => {
    active++; peak = Math.max(peak, active)
    await new Promise((r) => setTimeout(r, 10))
    order.push(n)
    active--
    return n
  })
  const results = await Promise.all([job(1), job(2), job(3), job(4), job(5)])
  assert.deepStrictEqual(results, [1, 2, 3, 4, 5])
  assert.strictEqual(peak, 2)
  assert.deepStrictEqual(order, [1, 2, 3, 4, 5])
})

test('mapWithConcurrency bounds fan-out and preserves order', async () => {
  let active = 0
  let peak = 0
  const out = await mapWithConcurrency([1, 2, 3, 4, 5, 6], 3, async (n) => {
    active++; peak = Math.max(peak, active)
    await new Promise((r) => setTimeout(r, 5))
    active--
    return n * 2
  })
  assert.deepStrictEqual(out, [2, 4, 6, 8, 10, 12])
  assert.strictEqual(peak, 3)
})

test('planner lock rejects a concurrent mutation for the same user, quota refunded', async () => {
  const planner = require('../services/plannerService')
  const { withPlannerLock, RECALC_TASK_CAP } = planner._test
  assert.strictEqual(RECALC_TASK_CAP, 200)
  let release
  const first = withPlannerLock('user-a', () => new Promise((r) => { release = r }))
  await assert.rejects(
    withPlannerLock('user-a', async () => {}),
    (e) => e.statusCode === 409 && e.refundQuota === true
  )
  // A different user is unaffected.
  assert.strictEqual(await withPlannerLock('user-b', async () => 'ok'), 'ok')
  release('done')
  assert.strictEqual(await first, 'done')
  // Lock is released after completion, including after a throw.
  await assert.rejects(withPlannerLock('user-a', async () => { throw new Error('boom') }))
  assert.strictEqual(await withPlannerLock('user-a', async () => 'again'), 'again')
})

test('planner create and recalculate insert replacements before deleting old tasks', () => {
  const src = read('services/plannerService.js')
  const createInsert = src.indexOf('const inserted = await Task.insertMany(')
  const createUpdate = src.indexOf('plan = await StudyPlan.findOneAndUpdate(')
  const createDelete = src.indexOf('await Task.deleteMany({ _id: { $in: oldTaskIds } })')
  assert.ok(createInsert > 0 && createInsert < createUpdate && createUpdate < createDelete,
    'create: insert new tasks, update plan, then delete old task ids')
  assert.ok(!src.includes('await Task.deleteMany({ planId: existing._id })'),
    'old delete-everything-first path is gone')

  const recalcInsert = src.indexOf('await Task.insertMany(newTaskDocs)')
  const recalcDelete = src.indexOf('_id: { $in: tasksToReschedule.map((t) => t._id) }')
  assert.ok(recalcInsert > 0 && recalcInsert < recalcDelete,
    'recalculate: insert replacement before deleting replaced ids')
  assert.ok(src.includes('tasksKeptUnchanged'),
    'tasks past the cap are reported, not silently dropped')
})

test('manual vector fallback is bounded, sorted, capped, and caches ready note ids', () => {
  const retrieval = require('../services/rag/retrievalService')
  assert.strictEqual(retrieval._test.MAX_MANUAL_SCAN, 500)
  assert.strictEqual(retrieval._test.manualScanLimiter.limit, 2)
  assert.strictEqual(typeof retrieval.invalidateReadyNoteCache, 'function')
  const src = read('services/rag/retrievalService.js')
  assert.ok(src.includes('.sort({ chunkIndex: 1, noteId: 1 })'), 'deterministic breadth-first order')
  assert.ok(src.includes('.limit(MAX_MANUAL_SCAN + 1)'), 'truncation is detected')
  assert.ok(src.includes('manualScanLimiter.run('), 'concurrent scans are capped')
  assert.ok(src.includes('readyNoteIdsFor(userObjectId)'), 'ready note ids are cached')
  assert.ok(src.includes('...versionFilter'), 'version filter runs in Mongo for the manual scan')
})

test('note processing is concurrency capped with a heartbeat and chunk cleanup', () => {
  const noteService = require('../services/noteService')
  assert.strictEqual(noteService.NOTE_PROCESSING_CONCURRENCY, 2)
  assert.strictEqual(noteService._test.processingLimiter.limit, 2)
  assert.strictEqual(noteService._test.HEARTBEAT_MS, 60000)
  const src = read('services/noteService.js')
  assert.ok(src.includes('enqueueNoteProcessing(note, text)'), 'create goes through the queue')
  assert.ok(src.includes('enqueueNoteProcessing(note, note.extractedText'), 'reprocess goes through the queue')
  assert.ok(!src.includes('\n  processNoteInBackground(note,'), 'no unbounded fire-and-forget call sites')
  const cleanup = src.indexOf('await NoteChunk.deleteMany({ noteId: note._id })\n      if (!(await stillPending()))')
  const insert = src.indexOf('await NoteChunk.insertMany(chunkDocs)')
  assert.ok(cleanup > 0 && cleanup < insert, 'old chunks deleted before new chunks insert')
  assert.ok(src.includes("processingStatus: 'pending'") && src.includes('startHeartbeat'),
    'heartbeat keeps slow-but-alive notes from the sweeper')
})

test('stream abandonment aborts provider work and records partial usage exactly once', () => {
  const groq = read('config/groq.js')
  const gemini = read('services/ai/geminiService.js')
  const chat = read('services/chatService.js')
  for (const [name, src] of [['groq', groq], ['gemini', gemini]]) {
    assert.ok(src.includes('Stream abandoned before completion'), `${name} logs abandonment`)
    assert.ok(src.includes('if (!logged)'), `${name} logs exactly once via finally`)
  }
  assert.ok(groq.includes("opts.signal.addEventListener('abort'"), 'caller signal wired into Groq fetch')
  assert.ok(groq.includes('if (opts.signal?.aborted)'), 'no fallback work after abort')
  assert.ok(chat.includes('new AbortController()'), 'chat owns an abort controller')
  assert.ok(chat.includes('abortController.abort()'), 'disconnect and idle timeout abort')
  assert.ok(chat.includes('iterator.return?.()'), 'iterator returned so usage finalizes')
  assert.ok(chat.includes('signal: abortController.signal'), 'signal passed to provider layer')
})

test('account deletion removes DB rows before files, with bounded fan-out', () => {
  const account = require('../services/accountService')
  assert.strictEqual(account._test.DB_DELETE_CONCURRENCY, 4)
  assert.strictEqual(account._test.FILE_DELETE_CONCURRENCY, 5)
  const src = read('services/accountService.js')
  const childDeletes = src.indexOf('await mapWithConcurrency(childDeletes')
  const userDelete = src.indexOf('await User.findByIdAndDelete(userId)')
  const fileDeletes = src.indexOf('mapWithConcurrency(files, FILE_DELETE_CONCURRENCY')
  assert.ok(childDeletes > 0 && childDeletes < userDelete && userDelete < fileDeletes,
    'child rows, then user, then stored files')
  assert.ok(src.includes('post-delete sweep'), 'in-flight recreations are swept')
  assert.ok(!src.includes('Promise.allSettled(\n    files.map'), 'unbounded file fan-out is gone')
})

test('Task and StudyPlan require userId; Note has the ready-lookup index', () => {
  const Task = require('../models/Task')
  const StudyPlan = require('../models/StudyPlan')
  const Note = require('../models/Note')
  assert.strictEqual(Task.schema.path('userId').isRequired, true)
  assert.strictEqual(Task.schema.path('planId').isRequired, true)
  assert.strictEqual(StudyPlan.schema.path('userId').isRequired, true)
  const indexes = Note.schema.indexes().map(([fields]) => fields)
  assert.ok(indexes.some((f) => f.userId === 1 && f.processingStatus === 1),
    'missing {userId, processingStatus} index added')
})

test('storage internals are stripped from API payloads and calls time out', () => {
  const storage = require('../services/storage/cloudinaryService')
  assert.ok(storage.UPLOAD_TIMEOUT_MS > 0 && storage.DELETE_TIMEOUT_MS > 0)
  const legacy = storage.withSignedFileUrl({
    _id: 'n1', title: 'Notes', fileUrl: 'https://example.com/f.pdf',
    publicId: 'secret-handle', resourceType: 'image', deliveryType: 'public',
  })
  assert.strictEqual(legacy.fileUrl, 'https://example.com/f.pdf')
  assert.ok(!('publicId' in legacy), 'publicId not exposed')
  assert.ok(!('resourceType' in legacy) && !('deliveryType' in legacy))
  const src = read('services/storage/cloudinaryService.js')
  assert.ok(src.includes('timeout: UPLOAD_TIMEOUT_MS') && src.includes('timeout: DELETE_TIMEOUT_MS'))
  const resumeService = read('services/resumeService.js')
  assert.ok(resumeService.includes('delete reviewObj.publicId'), 'resume analyze strips publicId')
})

test('resume delete removes the DB row before the stored file', () => {
  const src = read('routes/resume.js')
  const dbDelete = src.indexOf('await ResumeReview.deleteOne(')
  const fileDelete = src.indexOf('await fileUploader.deleteFile(')
  assert.ok(dbDelete > 0 && fileDelete > dbDelete, 'DB first, file second, like note delete')
})
