const test = require('node:test')
const assert = require('node:assert')
const { normalizeRubric, validateSetupInput } = require('../services/interviewService')
const { buildParsedPreview } = require('../services/resumeService')

test('rubric keeps only finite 1-10 subscores', () => {
  assert.deepStrictEqual(normalizeRubric({ coverage: 12, clarity: 7.4, depth: 'x' }),
    { coverage: 10, clarity: 7, depth: null })
  assert.strictEqual(normalizeRubric(null), null)
  assert.strictEqual(normalizeRubric({ coverage: 'a' }), null)
})

test('setup accepts an optional job description, capped', () => {
  const out = validateSetupInput({ role: 'Dev', experienceLevel: 'mid', jobDescription: 'x'.repeat(20000) })
  assert.strictEqual(out.jobDescription.length, 10000)
  assert.strictEqual(validateSetupInput({ role: 'Dev' }).jobDescription, '')
})

test('parsed preview reports real parser facts without contact values', () => {
  const preview = buildParsedPreview('Summary\nExperience at X\nSkills: React\nmail me at a@b.com github.com/x', 2)
  assert.strictEqual(preview.pageCount, 2)
  assert.deepStrictEqual(preview.sectionsDetected, ['Summary', 'Experience', 'Skills'])
  assert.strictEqual(preview.hasEmail, true)
  assert.strictEqual(preview.hasGitHub, true)
  assert.strictEqual(JSON.stringify(preview).includes('a@b.com'), false)
})

test('setup accepts roles from any field, not only software', () => {
  const out = validateSetupInput({ role: 'Staff Nurse', experienceLevel: 'entry', specialization: 'patient care' })
  assert.strictEqual(out.role, 'Staff Nurse')
  assert.strictEqual(out.specialization, 'patient care')
  assert.throws(
    () => validateSetupInput({ role: 'Teacher', specialization: 42 }),
    (e) => e.statusCode === 400 && /Focus areas/.test(e.message)
  )
})
