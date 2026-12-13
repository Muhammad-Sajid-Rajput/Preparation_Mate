const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

// Chunk 5 (deep scan P1 14/15): confirmed frontend bugs. These are
// source contracts over the frontend tree, in the same style as the
// other chunk tests, plus behavioural checks of the pure pieces
// (quiz-chrome regex, timeout classification) extracted from source.

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', '..', rel), 'utf8')

test('Review Today reads the already-unwrapped payload', () => {
  const src = read('frontend/src/components/dashboard/ReviewToday.jsx')
  assert.ok(!src.includes('res?.data'), 'must not double-unwrap the gaps payload')
  assert.ok(src.includes('setData(payload || null)'))
})

test('quiz chrome regex matches Mongo ObjectIds, not generate/results', () => {
  const src = read('frontend/src/components/layout/AppShell.jsx')
  const match = src.match(/isQuizTaking = (\/.*\/)\.test/)
  assert.ok(match, 'regex literal present')
  // eslint-disable-next-line no-eval
  const re = eval(match[1])
  assert.strictEqual(re.test('/app/quizzes/507f1f77bcf86cd799439011'), true)
  assert.strictEqual(re.test('/app/quizzes/generate'), false)
  assert.strictEqual(re.test('/app/quizzes/507f1f77bcf86cd799439011/results'), false)
  assert.strictEqual(re.test('/app/quizzes/123'), false)
})

test('saved dark theme is applied before paint and on load', () => {
  const html = read('frontend/index.html')
  assert.ok(html.includes("localStorage.getItem('pm_theme')"), 'pre-paint script reads saved theme')
  assert.ok(html.includes("classList.add('dark')"))
  const main = read('frontend/src/main.jsx')
  assert.ok(main.includes('initTheme()'), 'main applies theme before render')
  const theme = read('frontend/src/utils/theme.js')
  assert.ok(theme.includes('export const initTheme'))
})

test('quiz resume preserves saved answers', () => {
  const taking = read('frontend/src/pages/quizzes/QuizTaking.jsx')
  assert.ok(!taking.includes('!location.state?.quiz ? loadSessionState'),
    'restore must not be skipped when the quiz arrives via router state')
  assert.ok(taking.includes('const saved = loadSessionState'))
  const history = read('frontend/src/pages/quizzes/QuizHistory.jsx')
  assert.ok(history.includes('navigate(`/app/quizzes/${id}`)'),
    'Resume navigates by ID so the saved attempt is restored')
  assert.ok(!history.includes('state: { quiz: saved.quiz }'))
})

test('interview 409 recovers the saved result instead of retrying into 409', () => {
  const src = read('frontend/src/pages/interview/InterviewQA.jsx')
  assert.ok(src.includes('alreadyDone'), '409s are collected for recovery')
  assert.ok(src.includes('getInterviewHistory(1, 50)'), 'saved result is loaded from history')
  assert.ok(src.includes('alreadyEvaluated: true'), 'placeholder marks it evaluated with no invented score')
  assert.ok(src.includes('already being evaluated'), 'transient 409 stays retryable with honest copy')
  assert.ok(!src.includes('Its result is saved in your history.\''),
    'old dead-end failure message is gone')
})

test('planner confidence modal can be cancelled without completing', () => {
  const src = read('frontend/src/pages/planner/ActivePlan.jsx')
  assert.ok(src.includes('closeConfidenceModal'))
  assert.ok(src.includes('>Cancel<') || src.includes('Cancel\n'), 'cancel button present')
  assert.ok(src.includes("e.key === 'Escape'"), 'Escape cancels')
  assert.ok(src.includes('cancel to leave it incomplete'), 'copy says cancel leaves the task incomplete')
  const cancel = src.slice(src.indexOf('const closeConfidenceModal'), src.indexOf('const performToggleTask'))
  assert.ok(!cancel.includes('performToggleTask'), 'cancel path never completes the task')
})

test('OTP step resumes after refresh and duplicate registration copy is honest', () => {
  const src = read('frontend/src/pages/auth/Register.jsx')
  assert.ok(src.includes('pm_pending_registration'), 'pending verification persists for the tab session')
  assert.ok(src.includes('useState(pending ? 3 : 1)'), 'refresh resumes at the OTP step')
  assert.ok(src.includes('clearPendingRegistration()'), 'cleared on verify and start-over')
  assert.ok(!src.includes('status === 409'), 'dead check-email 409 branch removed')
  assert.ok(!src.includes('An account with this email already exists'),
    'no enumeration copy on register')
  assert.ok(src.includes('If a new account can be created for'),
    'OTP copy is honest for the duplicate-201 case')
  assert.ok(src.includes('check your inbox for sign-in guidance instead of a code'))
  assert.ok(src.includes('If this email has an unverified account, a new code has been sent.'),
    'resend copy matches the generic backend answer')
  const auth = read('frontend/src/context/AuthContext.jsx')
  assert.ok(auth.includes('return { success: true, data: res }'),
    'emailSent reaches the register page')
})

test('per-operation timeouts: generate and upload run longer than the default', () => {
  const config = read('frontend/src/config/app.config.js')
  const grab = (name) => {
    const m = config.match(new RegExp(`${name}: (\\d+)`))
    assert.ok(m, `${name} timeout present`)
    return Number(m[1])
  }
  assert.strictEqual(grab('default'), 30000)
  assert.ok(grab('aiGenerate') >= 180000, 'AI generation timeout covers slow providers')
  assert.ok(grab('upload') >= 180000, '20 MB upload timeout covers slow connections')
  assert.ok(grab('resumeAnalyze') > grab('aiGenerate'))
  for (const [file, needle] of [
    ['frontend/src/api/quizzesApi.js', 'apiTimeouts.aiGenerate'],
    ['frontend/src/api/plannerApi.js', 'apiTimeouts.aiGenerate'],
    ['frontend/src/api/careerApi.js', 'apiTimeouts.aiGenerate'],
    ['frontend/src/api/careerApi.js', 'apiTimeouts.resumeAnalyze'],
    ['frontend/src/api/notesApi.js', 'apiTimeouts.upload'],
  ]) {
    assert.ok(read(file).includes(needle), `${file} uses ${needle}`)
  }
})

test('timeout copy aligns with the ceilings and never invites a duplicate', () => {
  for (const file of [
    'frontend/src/pages/quizzes/QuizGenerate.jsx',
    'frontend/src/pages/planner/CreatePlan.jsx',
    'frontend/src/pages/interview/InterviewSetup.jsx',
  ]) {
    const src = read(file)
    assert.ok(!src.includes('can take up to a minute'), `${file} no longer promises a minute`)
    assert.ok(src.includes('up to 5 minutes'), `${file} copy matches the 300s ceiling`)
    assert.ok(src.includes('operationErrorMessage'), `${file} has a timeout-specific message`)
  }
  const errors = read('frontend/src/utils/handleApiError.js')
  assert.ok(errors.includes('ECONNABORTED'), 'axios timeout code is classified')
  assert.ok(errors.includes('may still finish on the server'))
  assert.ok(errors.includes('do not create a duplicate'))
})
