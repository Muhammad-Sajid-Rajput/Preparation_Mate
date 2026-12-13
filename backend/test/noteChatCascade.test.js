const test = require('node:test')
const assert = require('node:assert')
const Module = require('node:module')

// Deleting a note deletes its AI Assistant chats. General chats and
// chats about other notes stay. Orphans from before the cascade
// (linked to a gone note, or unlinked with only gone-note citations)
// are purged when the session list loads.
const U = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const N1 = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const N2 = 'cccccccccccccccccccccccc'
const GONE = 'dddddddddddddddddddddddd'
const S = (n) => String(n).padStart(24, 'e')

let notes
let sessions
const reset = () => {
  notes = [{ _id: N1, userId: U, title: 'One' }, { _id: N2, userId: U, title: 'Two' }]
  sessions = [
    { _id: S(1), userId: U, noteId: N1, title: 'about one', messages: [] },
    { _id: S(2), userId: U, noteId: N2, title: 'about two', messages: [] },
    { _id: S(3), userId: U, noteId: null, title: 'general', messages: [{ role: 'assistant', content: 'hi', sources: [] }] },
  ]
}
reset()

const matches = (doc, filter) => Object.entries(filter).every(([key, cond]) => {
  const value = doc[key] == null ? null : String(doc[key])
  if (cond && typeof cond === 'object' && ('$nin' in cond || '$in' in cond)) {
    const list = (cond.$nin || cond.$in).map(v => (v == null ? null : String(v)))
    return cond.$nin ? !list.includes(value) : list.includes(value)
  }
  return value === (cond == null ? null : String(cond))
})

const ChatSession = {
  deleteMany: async (filter) => {
    const before = sessions.length
    sessions = sessions.filter(s => !matches(s, filter))
    return { deletedCount: before - sessions.length }
  },
  deleteOne: async (filter) => {
    const before = sessions.length
    sessions = sessions.filter(s => !matches(s, filter))
    return { deletedCount: before - sessions.length }
  },
  find: (filter) => ({
    select: () => ({ lean: async () => sessions.filter(s => matches(s, filter)) }),
  }),
  findOne: (filter) => ({
    lean: async () => sessions.find(s => matches(s, filter)) || null,
  }),
  aggregate: async (pipeline) => sessions
    .filter(s => matches(s, pipeline[0].$match))
    .map(s => ({ ...s, messageCount: s.messages.length, lastMessagePreview: '' })),
}

const Note = {
  find: (filter) => ({
    select: () => ({ lean: async () => notes.filter(n => matches(n, filter)) }),
  }),
  findOne: async (filter) => notes.find(n => matches({ ...n, _id: n._id }, { _id: filter._id, userId: filter.userId })) || null,
  deleteOne: async (filter) => {
    notes = notes.filter(n => String(n._id) !== String(filter._id))
    return { deletedCount: 1 }
  },
}

const origLoad = Module._load
Module._load = function (request, ...rest) {
  if (request.endsWith('models/Note')) return Note
  if (request.endsWith('models/ChatSession')) return ChatSession
  if (request.endsWith('models/NoteChunk')) return { deleteMany: async () => ({}) }
  if (request.endsWith('models/Quiz')) return { updateMany: async () => ({}) }
  if (request.endsWith('models/Task')) return { updateMany: async () => ({}) }
  if (request.endsWith('utils/pdfParser')) return { extractText: async () => ({ text: '', pageCount: 1 }) }
  if (request.endsWith('storage/cloudinaryService')) return { uploadFile: async () => ({}), deleteFile: async () => {} }
  if (request.endsWith('ai/geminiService')) return { generateWithFallback: async () => ({ text: '[]' }) }
  if (request.endsWith('ai/embeddingService')) return {
    embedTexts: async (t) => t.map(() => [1]),
    selectChunksToEmbed: (t) => t.map((text, index) => ({ text, index })),
  }
  if (request.endsWith('rag/chunkService')) return { chunkText: () => ['chunk'] }
  return origLoad.call(this, request, ...rest)
}
const noteService = require('../services/noteService')
const chatService = require('../services/chatService')
// Mock stays installed: deleteNote requires ChatSession lazily.

test('deleteNote deletes only that note chats, keeps general and other-note chats', async () => {
  reset()
  await noteService.deleteNote(N1, U)
  assert.deepStrictEqual(sessions.map(s => s.title).sort(), ['about two', 'general'])
})

test('session list purges linked orphans and legacy unlinked orphans', async () => {
  reset()
  sessions.push(
    { _id: S(4), userId: U, noteId: GONE, title: 'linked orphan', messages: [] },
    {
      _id: S(5), userId: U, noteId: null, title: 'legacy orphan',
      messages: [{ role: 'assistant', content: 'x', sources: [{ noteId: GONE }] }],
    },
    {
      _id: S(6), userId: U, noteId: null, title: 'mixed citations',
      messages: [{ role: 'assistant', content: 'x', sources: [{ noteId: GONE }, { noteId: N2 }] }],
    },
  )
  const listed = await chatService.getSessions(U)
  assert.deepStrictEqual(
    listed.map(s => s.title).sort(),
    ['about one', 'about two', 'general', 'mixed citations']
  )
  assert.strictEqual(sessions.length, 4)
})

test('getSession deletes and hides an orphan session', async () => {
  reset()
  sessions.push({ _id: S(7), userId: U, noteId: GONE, title: 'orphan', messages: [] })
  assert.strictEqual(await chatService.getSession(U, S(7)), null)
  assert.ok(!sessions.some(s => s._id === S(7)))
})
