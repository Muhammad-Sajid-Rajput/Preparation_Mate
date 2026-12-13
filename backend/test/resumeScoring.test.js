const { test } = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const scoring = require('../services/resumeScoring')

const JD = 'Registered nurse needed. Patient care, medication administration, CPR, electronic health records. Patient care and medication safety daily. Electronic health records required.'
const RESUME = [
  'Jane Doe jane@mail.com +92 300 1234567',
  'Summary', 'Registered nurse with ward experience.',
  'Experience', 'Staff Nurse Jan 2020 - Dec 2021',
  '- Patient care for 30 patients', '- Medication administration rounds',
  'Staff Nurse Jun 2023 - Present', '- CPR response team member', '- Trained 5 junior nurses',
  'Education', 'BSN 2019', 'Skills', 'Patient care, CPR',
].join('\n')

test('keyword match is deterministic and phrase aware', () => {
  const a = scoring.keywordAnalysis(RESUME, JD, 'Registered Nurse')
  const b = scoring.keywordAnalysis(RESUME, JD, 'Registered Nurse')
  assert.deepStrictEqual(a, b)
  assert.strictEqual(a.basis, 'job-description')
  assert.ok(a.matchedKeywords.includes('patient care'))
  assert.ok(a.missingKeywords.some((k) => k.keyword === 'electronic health'))
  assert.ok(a.score > 0 && a.score < 100)
})

test('synonyms fold JS and React.js', () => {
  const r = scoring.keywordAnalysis('JavaScript and React developer', 'JS and React.js required. JavaScript daily.', 'Frontend Developer')
  assert.ok(r.matchedKeywords.includes('javascript'))
  assert.ok(r.matchedKeywords.includes('react'))
})

test('no job description is honestly labelled target-role-only', () => {
  const r = scoring.keywordAnalysis(RESUME, '', 'Registered Nurse')
  assert.strictEqual(r.basis, 'target-role-only')
  assert.ok(r.keywordsChecked > 0)
})

test('employment gaps computed from date ranges', () => {
  const r = scoring.experienceAnalysis(RESUME, new Date(2026, 11, 14))
  assert.strictEqual(r.rangesFound, 2)
  assert.strictEqual(r.gaps.length, 1)
  assert.strictEqual(r.gaps[0].months, 17)
  assert.ok(r.totalMonths >= 60)
})

test('no dated history scores unknown-middle, not zero', () => {
  const r = scoring.experienceAnalysis('Freelance designer with many clients.')
  assert.strictEqual(r.datedHistoryFound, false)
  assert.strictEqual(r.score, 40)
})

test('formatting checks are explicit and sum to score', () => {
  const preview = { sectionsDetected: ['Summary', 'Experience', 'Education', 'Skills'], hasEmail: true, hasPhone: true, pageCount: 1 }
  const r = scoring.formattingAnalysis(RESUME, preview)
  assert.strictEqual(r.checks.reduce((s, c) => s + (c.passed ? c.points : 0), 0), r.score)
  assert.strictEqual(r.format, 'Good')
  assert.strictEqual(r.length, 'Optimal')
})

test('blend weights differ with and without a job description', () => {
  const withJd = scoring.blendScore({ keyword: 100, experience: 0, formatting: 0, aiJudgement: 0, hasJobDescription: true })
  const without = scoring.blendScore({ keyword: 100, experience: 0, formatting: 0, aiJudgement: 0, hasJobDescription: false })
  assert.strictEqual(withJd.finalScore, 40)
  assert.strictEqual(without.finalScore, 15)
})

test('service blends in code and AI only judges', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'services', 'resumeService.js'), 'utf8')
  assert.ok(src.includes('judgementScore'))
  assert.ok(src.includes('scoring.blendScore'))
  assert.ok(src.includes('scoreBreakdown'))
  assert.ok(!src.includes('"atsScore": number'))
})
