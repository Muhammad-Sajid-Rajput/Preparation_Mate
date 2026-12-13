const test = require('node:test')
const assert = require('node:assert')
const Module = require('node:module')

// Deleted note reappearing on first refresh: the record must be
// deleted before slow cleanup, and API responses must be no-store.
const order = []
let cloudinaryFails = false
const note = { _id: 'n1', userId: 'u1', publicId: 'pub1', resourceType: 'image', deliveryType: 'authenticated' }
const origLoad = Module._load
Module._load = function (request, ...rest) {
  if (request.endsWith('models/Note')) return {
    findOne: async () => note,
    deleteOne: async () => { order.push('note') },
  }
  if (request.endsWith('models/NoteChunk')) return { deleteMany: async () => { order.push('chunks') } }
  if (request.endsWith('models/ChatSession')) return { deleteMany: async () => { order.push('chats'); return { deletedCount: 1 } } }
  if (request.endsWith('models/Quiz')) return { updateMany: async () => { order.push('quizzes') } }
  if (request.endsWith('models/Task')) return { updateMany: async () => { order.push('tasks') } }
  if (request.endsWith('utils/pdfParser')) return { extractText: async () => ({ text: '', pageCount: 1 }) }
  if (request.endsWith('storage/cloudinaryService')) return {
    uploadFile: async () => ({}),
    deleteFile: async () => {
      order.push('cloudinary')
      if (cloudinaryFails) throw new Error('cloudinary down')
    },
  }
  if (request.endsWith('ai/geminiService')) return { generateWithFallback: async () => ({ text: '[]' }) }
  if (request.endsWith('ai/embeddingService')) return {
    embedTexts: async (t) => t.map(() => [1]),
    selectChunksToEmbed: (t) => t.map((text, index) => ({ text, index })),
  }
  if (request.endsWith('rag/chunkService')) return { chunkText: () => ['chunk'] }
  return origLoad.call(this, request, ...rest)
}
const noteService = require('../services/noteService')
const noStore = require('../middleware/noStore')

test('deleteNote removes the record before any cleanup', async () => {
  order.length = 0
  const deleted = await noteService.deleteNote('n1', 'u1')
  assert.strictEqual(deleted, note)
  assert.strictEqual(order[0], 'note')
  assert.deepStrictEqual([...order].sort(), ['chats', 'chunks', 'cloudinary', 'note', 'quizzes', 'tasks'])
})

test('deleteNote still succeeds when Cloudinary cleanup fails', async () => {
  order.length = 0
  cloudinaryFails = true
  try {
    const deleted = await noteService.deleteNote('n1', 'u1')
    assert.strictEqual(deleted, note)
    assert.strictEqual(order[0], 'note')
  } finally {
    cloudinaryFails = false
  }
})

test('noStore sets Cache-Control no-store and continues', () => {
  const headers = {}
  let nextCalled = false
  noStore({}, { setHeader: (k, v) => { headers[k] = v } }, () => { nextCalled = true })
  assert.strictEqual(headers['Cache-Control'], 'no-store')
  assert.strictEqual(nextCalled, true)
})
