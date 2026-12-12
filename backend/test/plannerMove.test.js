const test = require('node:test')
const assert = require('node:assert')
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test-access'
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh'
const { validateMoveDate } = require('../services/plannerService')

test('move date validation: format, past, exam bound', () => {
  assert.strictEqual(validateMoveDate('2026-12-20', '2026-12-12', '2026-12-31'), null)
  assert.match(validateMoveDate('20-12-2026', '2026-12-12', null), /YYYY-MM-DD/)
  assert.match(validateMoveDate('2026-02-30', '2026-01-01', null), /Invalid/)
  assert.match(validateMoveDate('2026-12-01', '2026-12-12', null), /past/)
  assert.match(validateMoveDate('2027-01-05', '2026-12-12', '2026-12-31'), /exam/)
  assert.strictEqual(validateMoveDate('2026-12-12', '2026-12-12', '2026-12-12'), null)
})
