const test = require('node:test')
const assert = require('node:assert')

const { createErrorAlerter } = require('../utils/errorAlerts')

const makeAlerter = (overrides = {}) => {
  const sent = []
  let clock = Date.parse('2026-12-26T00:00:00.000Z')
  const alerter = createErrorAlerter({
    send: async (mail) => { sent.push(mail) },
    to: 'owner@example.com',
    now: () => clock,
    log: { error: () => {} },
    ...overrides,
  })
  return { alerter, sent, advance: (ms) => { clock += ms } }
}

test('error alert sends one email with source, request and stack', async () => {
  const { alerter, sent } = makeAlerter()
  const result = await alerter.alert({
    source: 'backend',
    error: new Error('database exploded'),
    method: 'POST',
    path: '/api/notes',
    status: 500,
  })
  assert.strictEqual(result.sent, true)
  assert.strictEqual(sent.length, 1)
  assert.strictEqual(sent[0].to, 'owner@example.com')
  assert.match(sent[0].subject, /\[Preparation Mate\] backend error: database exploded/)
  assert.match(sent[0].text, /Request: POST \/api\/notes/)
  assert.match(sent[0].text, /Stack:/)
})

test('same error inside cooldown is suppressed and counted', async () => {
  const { alerter, sent, advance } = makeAlerter()
  const details = { source: 'backend', error: new Error('boom 123'), path: '/api/x' }
  await alerter.alert(details)
  const second = await alerter.alert(details)
  const third = await alerter.alert({
    ...details,
    error: new Error('boom 456'),
  })
  assert.strictEqual(second.reason, 'cooldown')
  assert.strictEqual(third.reason, 'cooldown')
  assert.strictEqual(sent.length, 1)

  advance(61 * 60 * 1000)
  const afterCooldown = await alerter.alert(details)
  assert.strictEqual(afterCooldown.sent, true)
  assert.strictEqual(sent.length, 2)
  assert.match(sent[1].text, /also happened 2 more time/)
})

test('daily cap stops alert mail even for distinct errors', async () => {
  const { alerter, sent } = makeAlerter({ dailyCap: 2 })
  await alerter.alert({ error: new Error('one'), path: '/a' })
  await alerter.alert({ error: new Error('two'), path: '/b' })
  const third = await alerter.alert({ error: new Error('three'), path: '/c' })
  assert.strictEqual(third.sent, false)
  assert.strictEqual(third.reason, 'daily_cap')
  assert.strictEqual(sent.length, 2)
})

test('alerting is silent when no recipient is configured', async () => {
  const { alerter, sent } = makeAlerter({ to: '' })
  const result = await alerter.alert({ error: new Error('boom') })
  assert.strictEqual(result.sent, false)
  assert.strictEqual(result.reason, 'not_configured')
  assert.strictEqual(sent.length, 0)
})

test('a failing email transport never throws into the app', async () => {
  const { alerter } = makeAlerter({
    send: async () => { throw new Error('resend down') },
  })
  const result = await alerter.alert({ error: new Error('boom') })
  assert.strictEqual(result.sent, false)
  assert.strictEqual(result.reason, 'send_failed')
})

test('frontend crash report shape alerts with frontend source', async () => {
  const { alerter, sent } = makeAlerter()
  const result = await alerter.alert({
    source: 'frontend',
    message: 'Cannot read properties of undefined',
    stack: 'at Dashboard.jsx:10',
    path: '/app/dashboard',
  })
  assert.strictEqual(result.sent, true)
  assert.match(sent[0].subject, /frontend error/)
  assert.match(sent[0].text, /Source: frontend/)
})
