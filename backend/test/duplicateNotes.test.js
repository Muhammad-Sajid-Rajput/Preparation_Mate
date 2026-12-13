const test = require('node:test')
const assert = require('node:assert')
const Module = require('node:module')

// Duplicate note prevention: identity is file bytes per user.
let notes, uploads, deletes, createError, nextId
function reset() {
  notes = new Map(); uploads = 0; deletes = []; createError = null; nextId = 1
}
reset()
const eq = (a, b) => String(a) === String(b)
function matches(doc, filter) {
  return Object.entries(filter).every(([k, v]) => eq(doc[k], v))
}
const chain = (result) => ({
  select: () => chain(result),
  then: (res, rej) => Promise.resolve(result).then(res, rej),
})
const NoteStub = {
  findOne: (filter) => chain([...notes.values()].find((n) => matches(n, filter)) || null),
  findOneAndUpdate: async (filter, update) => {
    const doc = [...notes.values()].find((n) => matches(n, filter))
    if (!doc) return null
    Object.assign(doc, update.$set || {})
    return doc
  },
  create: async (d) => {
    if (createError) throw createError
    const doc = { _id: `note${nextId++}`, createdAt: new Date(), ...d }
    notes.set(doc._id, doc)
    return doc
  },
  exists: async () => null,
}
const origLoad = Module._load
Module._load = function (request, ...rest) {
  if (request.endsWith('models/Note')) return NoteStub
  if (request.endsWith('models/NoteChunk')) return { deleteMany: async () => ({}), insertMany: async () => [] }
  if (request.endsWith('utils/pdfParser')) return { extractText: async () => ({ text: 'body', pageCount: 3 }) }
  if (request.endsWith('storage/cloudinaryService')) return {
    uploadFile: async () => ({ url: 'u', publicId: `pub${++uploads}`, resourceType: 'image', deliveryType: 'authenticated' }),
    deleteFile: async (id) => { deletes.push(id) },
  }
  if (request.endsWith('ai/geminiService')) return { generateWithFallback: async () => ({ text: '["T"]' }) }
  if (request.endsWith('ai/embeddingService')) return {
    embedTexts: async (t) => t.map(() => [1]),
    selectChunksToEmbed: (t) => t.map((text, index) => ({ text, index })),
  }
  if (request.endsWith('rag/chunkService')) return { chunkText: () => ['chunk'] }
  return origLoad.call(this, request, ...rest)
}
const noteService = require('../services/noteService')
const U1 = 'user1'; const U2 = 'user2'
const buf = (s) => Buffer.from(s)

test('same bytes under a different name is a 409 duplicate, no upload spent', async () => {
  reset()
  const first = await noteService.createNote(U1, 'Thesis', buf('PDF-A'), 'thesis.pdf')
  assert.ok(first.fileHash)
  await assert.rejects(
    () => noteService.createNote(U1, 'Renamed copy', buf('PDF-A'), 'copy.pdf'),
    (err) => err.statusCode === 409 && err.code === 'DUPLICATE_NOTE'
      && err.existing.id === String(first._id) && err.existing.title === 'Thesis'
      && err.refundQuota === true
  )
  assert.equal(uploads, 1)
})

test('same name with different bytes is allowed', async () => {
  reset()
  await noteService.createNote(U1, 'Thesis', buf('PDF-A'), 'thesis.pdf')
  const second = await noteService.createNote(U1, 'Thesis', buf('PDF-B'), 'thesis.pdf')
  assert.ok(second._id)
  assert.equal(notes.size, 2)
})

test('same file for a different user is allowed', async () => {
  reset()
  await noteService.createNote(U1, 'Thesis', buf('PDF-A'), 'thesis.pdf')
  const other = await noteService.createNote(U2, 'Thesis', buf('PDF-A'), 'thesis.pdf')
  assert.ok(other._id)
})

test('re-uploading a failed note retries it in place', async () => {
  reset()
  const first = await noteService.createNote(U1, 'Thesis', buf('PDF-A'), 'thesis.pdf')
  first.processingStatus = 'failed'
  const retried = await noteService.createNote(U1, 'Thesis v2', buf('PDF-A'), 'thesis.pdf')
  assert.equal(String(retried._id), String(first._id))
  assert.equal(retried.title, 'Thesis v2')
  assert.equal(retried.processingStatus, 'pending')
  assert.equal(notes.size, 1)
  assert.ok(deletes.length >= 1, 'old stored file removed')
})

test('duplicate-key race maps to 409 with the winning note', async () => {
  reset()
  const winner = await noteService.createNote(U1, 'Thesis', buf('PDF-A'), 'thesis.pdf')
  // Simulate: pre-check saw nothing, insert lost the unique-index race.
  const realFindOne = NoteStub.findOne
  let calls = 0
  NoteStub.findOne = (filter) => (++calls === 1 ? chain(null) : realFindOne(filter))
  createError = Object.assign(new Error('E11000 duplicate key'), { code: 11000 })
  try {
    await assert.rejects(
      () => noteService.createNote(U1, 'Copy', buf('PDF-A'), 'copy.pdf'),
      (err) => err.statusCode === 409 && err.code === 'DUPLICATE_NOTE'
        && err.existing.id === String(winner._id)
    )
  } finally {
    NoteStub.findOne = realFindOne
    createError = null
  }
  assert.ok(deletes.length >= 1, 'losing upload cleaned up')
})
