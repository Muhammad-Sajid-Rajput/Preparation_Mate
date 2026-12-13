const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..', '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

const { validateQuestionSet, formatQuizResult } = require('../services/quizService')
const { ipKey } = require('../middleware/rateLimiter')
const { parsePagination, MAX_SKIP } = require('../utils/pagination')

const mcq = (text) => ({ text, options: ['A', 'B', 'C', 'D'], correctIndex: 0, topic: 'T', explanation: '' })
const tf = (text) => ({ text, options: ['True', 'False'], correctIndex: 0, topic: 'T', explanation: '' })

test('quiz set validation: exact count, type options, duplicates', () => {
  assert.strictEqual(validateQuestionSet([mcq('Q1'), mcq('Q2')], 2, 'multiple_choice').length, 2)
  assert.throws(() => validateQuestionSet([mcq('Q1')], 2, 'multiple_choice'), /instead of 2/)
  assert.throws(() => validateQuestionSet([mcq('Q1'), mcq('Q2'), mcq('Q3')], 2, 'multiple_choice'), /instead of 2/)
  assert.throws(() => validateQuestionSet([mcq('Q1')], 1, 'true_false'), /not a true\/false/)
  assert.strictEqual(validateQuestionSet([tf('Q1')], 1, 'true_false').length, 1)
  assert.throws(
    () => validateQuestionSet([{ text: 'Q', options: ['A', 'B', 'C'], correctIndex: 0 }], 1, 'multiple_choice'),
    /exactly 4 options/)
  assert.strictEqual(validateQuestionSet([tf('Q1'), mcq('Q2')], 2, 'mixed').length, 2)
  assert.throws(() => validateQuestionSet([mcq('Same?'), mcq(' same? ')], 2, 'multiple_choice'), /duplicate/)
})

test('quiz result topic breakdown carries correct/total denominators', () => {
  const result = formatQuizResult(
    { _id: 'r1', answers: [0, -1], score: 50, topicScores: [{ topic: 'T', correct: 1, total: 2 }] },
    { _id: 'q1', questions: [
      { text: 'a', options: ['x', 'y'], correctIndex: 0 },
      { text: 'b', options: ['x', 'y'], correctIndex: 1 },
    ] })
  assert.deepStrictEqual(result.topicBreakdown, [{ topic: 'T', correct: 1, total: 2, score: 50 }])
  assert.strictEqual(result.skipped, 1)
  assert.strictEqual(result.questionReview[1].userAnswer, '-1')
})

test('IPv6 limiter key collapses compressed forms into one /64', () => {
  assert.strictEqual(ipKey({ ip: '2001:db8::1' }), ipKey({ ip: '2001:db8:0:0:ffff::99' }))
  assert.strictEqual(ipKey({ ip: '2001:db8::1' }), 'ip:2001:db8:0:0::/64')
  assert.strictEqual(ipKey({ ip: '::1' }), 'ip:0:0:0:0::/64')
  assert.strictEqual(ipKey({ ip: 'fe80::1%eth0' }), 'ip:fe80:0:0:0::/64')
  assert.notStrictEqual(ipKey({ ip: '2001:db8:1::1' }), ipKey({ ip: '2001:db8:2::1' }))
})

test('pagination skip is capped', () => {
  const p = parsePagination({ page: '999999999', limit: '100' })
  assert.ok(p.skip <= MAX_SKIP)
  assert.deepStrictEqual(parsePagination({ page: '3', limit: '20' }), { page: 3, limit: 20, skip: 40 })
})

test('export endpoint covers every user-owned collection, strips storage', () => {
  const src = read('backend/routes/users.js')
  assert.match(src, /router\.get\('\/me\/export'/)
  for (const model of ['Note', 'Quiz', 'QuizResult', 'TopicMastery', 'StudyPlan',
    'Task', 'ChatSession', 'InterviewSession', 'ResumeReview']) {
    assert.match(src, new RegExp(`${model}\\.find`), model)
  }
  assert.match(src, /stripStorage/)
  assert.match(src, /passwordHash/)
})

test('prompt injection: raw user/AI strings are delimited, not interpolated', () => {
  const quiz = read('backend/services/quizService.js')
  assert.doesNotMatch(quiz, /Focus ONLY on these specific topics: \$\{topics/)
  assert.match(quiz, /delimitUntrusted\('topic filter'/)
  const resume = read('backend/services/resumeService.js')
  assert.doesNotMatch(resume, /Target Role: \$\{targetRole\}/)
  assert.match(resume, /delimitUntrusted\('target role'/)
  const planner = read('backend/services/plannerService.js')
  assert.doesNotMatch(planner, /EXAM: \$\{(plan\.)?examName\}/)
  assert.match(planner, /delimitUntrusted\('exam name'/)
  const chat = read('backend/services/chatService.js')
  assert.doesNotMatch(chat, /note titled/)
  assert.match(chat, /delimitUntrusted\('selected note'/)
})

test('chat does not embed when there are no ready notes', () => {
  const chat = read('backend/services/chatService.js')
  assert.match(chat, /hasReadyNotes/)
  assert.match(chat, /processingStatus: 'ready'/)
  assert.match(chat, /chat_embed_failed/)
})

test('honesty: dashboard min-data, no invented minutes, quiz/resume denominators', () => {
  const dash = read('frontend/src/pages/dashboard/Dashboard.jsx')
  assert.match(dash, /attempts \|\| 0\) >= MIN_ATTEMPTS && t\.mastery < 60/)
  assert.doesNotMatch(dash, /estimatedMins \|\| 30/)
  assert.match(dash, /knowledge gaps could not be loaded/i)
  const history = read('frontend/src/pages/quizzes/QuizHistory.jsx')
  assert.doesNotMatch(history, /i\.score \|\| 0/)
  assert.match(history, /average across/)
  assert.match(history, /Not scored/)
  const results = read('frontend/src/pages/quizzes/QuizResults.jsx')
  assert.match(results, /Skipped/)
  const resume = read('frontend/src/pages/resume/ResumeAnalysis.jsx')
  assert.doesNotMatch(resume, /atsScore \|\| 0/)
  assert.match(resume, /No score recorded/)
  assert.match(resume, /Print \/ save as PDF/)
  assert.match(resume, /openPastReview/)
})

test('landing claims and legal pages', () => {
  const landing = read('frontend/src/pages/landing/Landing.jsx')
  assert.doesNotMatch(landing, /[Ii]nstallable/)
  assert.doesNotMatch(landing, /checklist/i)
  assert.doesNotMatch(landing, /open the cited section/)
  assert.match(landing, /daily limits/)
  assert.match(landing, /\/privacy/)
  assert.match(landing, /\/terms/)
  assert.match(landing, /\/contact/)
  const legal = read('frontend/src/pages/legal/LegalPages.jsx')
  assert.match(legal, /PrivacyPage/)
  assert.match(legal, /TermsPage/)
  assert.match(legal, /ContactPage/)
})

test('register asks the goal, error boundary and initials are honest', () => {
  const register = read('frontend/src/pages/auth/Register.jsx')
  assert.doesNotMatch(register, /goal: 'both'/)
  assert.match(register, /What are you preparing for/)
  const boundary = read('frontend/src/components/ErrorBoundary.jsx')
  assert.doesNotMatch(boundary, /has been noted/)
  const profile = read('frontend/src/pages/account/Profile.jsx')
  assert.doesNotMatch(profile, /return 'SA'/)
})

test('a11y: dialogs, drawer, keyboard controls, labels, canvas', () => {
  const palette = read('frontend/src/components/layout/CommandPalette.jsx')
  assert.match(palette, /useFocusTrap/)
  const upload = read('frontend/src/pages/notes/UploadModal.jsx')
  assert.match(upload, /role="dialog"/)
  assert.match(upload, /useFocusTrap/)
  const drawer = read('frontend/src/components/layout/BottomTabBar.jsx')
  assert.match(drawer, /drawerOpen && \(/)
  assert.match(drawer, /role="dialog"/)
  const sidebar = read('frontend/src/components/layout/Sidebar.jsx')
  assert.match(sidebar, /aria-label=\{item\.name\}/)
  const pdf = read('frontend/src/components/notes/PdfPreview.jsx')
  assert.match(pdf, /role="img"/)
  assert.match(pdf, /aria-label=/)
  const planner = read('frontend/src/pages/planner/ActivePlan.jsx')
  assert.match(planner, /role="checkbox"/)
  assert.match(planner, /aria-pressed=\{isSelected\}/)
  const css = read('frontend/src/index.css')
  assert.match(css, /forced-colors: active/)
  assert.match(css, /--c-primary-dark/)
})

test('dead code removed', () => {
  assert.doesNotMatch(read('frontend/src/api/userApi.js'), /export const getMe/)
  assert.doesNotMatch(read('frontend/src/context/ToastContext.jsx'), /createContext/)
  assert.doesNotMatch(read('frontend/src/pages/notes/UploadModal.jsx'), /initialFile/)
  assert.doesNotMatch(read('frontend/src/components/layout/Topbar.jsx'), /onToggleMobileMenu/)
  assert.doesNotMatch(read('frontend/src/utils/formatDate.js'), /export const formatTime/)
  const pkg = JSON.parse(read('frontend/package.json'))
  assert.ok(!pkg.devDependencies?.['@types/react'])
  assert.ok(!pkg.dependencies?.['@types/react'])
  const css = read('frontend/src/index.css')
  assert.strictEqual(css.split('.animation-delay-300 {').length - 1, 1)
})
