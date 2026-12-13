import { currentUserId } from './authSession.js'

// Same-tab restore for ID routes whose data arrives via router state.
// A refresh loses location.state; sessionStorage survives refresh but is
// cleared when the tab closes. Proper GET-by-id endpoints would replace this.
//
// Every entry is user-scoped: the storage key carries the signed-in
// account id, so unfinished quiz/interview/resume/chat state saved by
// one account is invisible to the next account on a shared browser.
// Legacy unscoped keys (saved before scoping existed) cannot be
// attributed to an account, so they are deleted rather than read.
// Nothing is persisted while signed out.
const SCOPED_PREFIX = 'pm_u:'
const PRIVATE_PREFIXES = ['pm_quiz_', 'pm_interview_', 'pm_resume_', 'pm_chat_']
const PENDING_REGISTRATION_KEY = 'pm_pending_registration'

const scopedKey = (key, userId = currentUserId()) =>
  userId ? `${SCOPED_PREFIX}${encodeURIComponent(userId)}:${key}` : null

const removeKey = (key) => {
  try { sessionStorage.removeItem(key) } catch { /* blocked */ }
}

export const saveSessionState = (key, value) => {
  const scoped = scopedKey(key)
  removeKey(key) // legacy unscoped copy, if any
  if (!scoped) return
  try { sessionStorage.setItem(scoped, JSON.stringify(value)) } catch { /* storage full or blocked */ }
}

export const loadSessionState = (key) => {
  removeKey(key) // legacy unscoped copy is unattributable; never read it
  const scoped = scopedKey(key)
  if (!scoped) return null
  try {
    const raw = sessionStorage.getItem(scoped)
    return raw ? JSON.parse(raw) : null
  } catch { return null }
}

export const clearSessionState = (key) => {
  removeKey(key)
  const scoped = scopedKey(key)
  if (scoped) removeKey(scoped)
}

// All entries for the current account whose logical key starts with
// `prefix`, as { key, id, saved } where id is the logical key with the
// prefix stripped. Other accounts' entries and legacy keys are not
// returned (legacy keys are purged).
export const listSessionState = (prefix) => {
  const scopedPrefix = scopedKey(prefix)
  const entries = []
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (PRIVATE_PREFIXES.some((p) => key.startsWith(p))) {
        removeKey(key) // legacy unscoped
      } else if (scopedPrefix && key.startsWith(scopedPrefix)) {
        const logicalKey = prefix + key.slice(scopedPrefix.length)
        entries.push({
          key: logicalKey,
          id: key.slice(scopedPrefix.length),
          saved: loadSessionState(logicalKey),
        })
      }
    }
  } catch { return [] }
  return entries
}

// Wipe every private entry in this tab, whichever account saved it:
// unfinished quizzes, interviews, resume analyses, chat drafts, and a
// pending registration email. Called on logout, account switch, and
// forced session expiry so nothing readable survives the account.
export const clearAllPrivateSessionState = () => {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (
        key.startsWith(SCOPED_PREFIX)
        || key === PENDING_REGISTRATION_KEY
        || PRIVATE_PREFIXES.some((p) => key.startsWith(p))
      ) {
        removeKey(key)
      }
    }
  } catch { /* blocked */ }
}
