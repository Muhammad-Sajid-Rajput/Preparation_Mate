const { test } = require('node:test')
const assert = require('node:assert')
const quizService = require('../services/quizService')

test('cleanTitle replaces em dash in old quiz titles with a colon', () => {
  assert.strictEqual(quizService.cleanTitle('thermax_final_last \u2014 Quiz'), 'thermax_final_last: Quiz')
  assert.strictEqual(quizService.cleanTitle('WE MID: Quiz'), 'WE MID: Quiz')
  assert.strictEqual(quizService.cleanTitle(''), '')
  assert.strictEqual(quizService.cleanTitle(null), '')
})
