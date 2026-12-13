// Zero-notes is an account state: history rows (quizzes, chats) keep
// their stored note title, but must be labelled when the source note
// no longer exists instead of implying it can still be opened.
const isNoteDeleted = (noteId, existingNoteIds) =>
  Boolean(noteId) && !existingNoteIds.has(String(noteId))

const annotateNoteDeleted = (items, existingNoteIds, getNoteId = (i) => i.noteId) =>
  (items || []).map((item) => ({
    ...item,
    noteDeleted: isNoteDeleted(getNoteId(item), existingNoteIds),
  }))

module.exports = { isNoteDeleted, annotateNoteDeleted }
