const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

const {
  dedupeChain,
  createAttemptBudget,
  withTimeout,
  clampMaxOutputTokens,
  capPrompt,
  parsePositiveInt,
  AI_MAX_OUTPUT_TOKENS,
  AI_MAX_PROMPT_CHARS,
  AttemptCapError,
  AiTimeoutError,
} = require('../config/ai')
const { callWithBackoff } = require('../services/ai/geminiService')
const { selectChunksToEmbed } = require('../services/ai/embeddingService')
const {
  assertWithinDailySpendCeiling,
  evaluateSpend,
} = require('../services/ai/spendCeiling')
const { capMessages } = require('../config/groq')
const plannerService = require('../services/plannerService')

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8')

test('model chains are deduped, planner chain no longer repeats flash', () => {
  assert.deepStrictEqual(dedupeChain(['flash', 'pro', 'flash']), ['flash', 'pro'])
  assert.deepStrictEqual(dedupeChain(['flash', 'flash']), ['flash'])
  assert.deepStrictEqual(dedupeChain([null, 'pro', undefined, 'pro']), ['pro'])
  assert.deepStrictEqual(dedupeChain([]), [])
})

test('attempt budget caps total provider calls across retries', async () => {
  const budget = createAttemptBudget(2)
  assert.strictEqual(budget.remaining, 2)
  budget.consume()
  budget.consume()
  assert.strictEqual(budget.exhausted, true)
  assert.throws(() => budget.consume(), (err) =>
    err instanceof AttemptCapError && err.statusCode === 503 && err.code === 'AI_ATTEMPT_CAP')

  // Backoff retries consume the same budget: a rate-limited call with
  // a budget of 2 is tried twice, not maxRetries times per layer.
  let calls = 0
  const rateLimited = async () => {
    calls++
    throw Object.assign(new Error('429 quota'), { status: 429 })
  }
  await assert.rejects(
    callWithBackoff(rateLimited, createAttemptBudget(2), 5, 1),
    /429/
  )
  assert.strictEqual(calls, 2)

  // Non-rate-limit errors are not retried at all.
  calls = 0
  await assert.rejects(
    callWithBackoff(async () => { calls++; throw new Error('bad request') },
      createAttemptBudget(8), 3, 1),
    /bad request/
  )
  assert.strictEqual(calls, 1)
})

test('per-call timeout rejects slow calls and passes fast ones', async () => {
  await assert.rejects(
    withTimeout(new Promise((resolve) => setTimeout(resolve, 200)), 20),
    (err) => err instanceof AiTimeoutError && err.statusCode === 504
  )
  assert.strictEqual(await withTimeout(Promise.resolve('ok'), 1000), 'ok')
})

test('output tokens, prompt size, and env numbers are capped', () => {
  assert.strictEqual(clampMaxOutputTokens(999999), AI_MAX_OUTPUT_TOKENS)
  assert.strictEqual(clampMaxOutputTokens(512), 512)
  assert.strictEqual(clampMaxOutputTokens(undefined), AI_MAX_OUTPUT_TOKENS)
  assert.strictEqual(capPrompt('x'.repeat(AI_MAX_PROMPT_CHARS + 10)).length, AI_MAX_PROMPT_CHARS)
  assert.strictEqual(parsePositiveInt('abc', 30), 30)
  assert.strictEqual(parsePositiveInt('-5', 30), 30)
  assert.strictEqual(parsePositiveInt('999', 30, 100), 100)

  const capped = capMessages([
    { role: 'system', content: 'a'.repeat(AI_MAX_PROMPT_CHARS) },
    { role: 'user', content: 'b'.repeat(1000) },
  ])
  assert.strictEqual(capped.reduce((sum, m) => sum + m.content.length, 0), AI_MAX_PROMPT_CHARS)
})

test('embedding chunk cap samples evenly and keeps original indexes', () => {
  const texts = Array.from({ length: 278 }, (_, i) => `chunk-${i}`)
  const selected = selectChunksToEmbed(texts, 100)
  assert.strictEqual(selected.length, 100)
  assert.strictEqual(selected[0].index, 0)
  assert.ok(selected.at(-1).index > 250, 'sampling reaches the end of the document')
  const indexes = selected.map((c) => c.index)
  assert.deepStrictEqual(indexes, [...indexes].sort((a, b) => a - b))
  assert.strictEqual(new Set(indexes).size, indexes.length)

  const small = selectChunksToEmbed(['a', 'b'], 100)
  assert.deepStrictEqual(small, [{ text: 'a', index: 0 }, { text: 'b', index: 1 }])
})

test('daily spend ceiling enforces, disables honestly, and fails closed', async () => {
  const env = { DAILY_BUDGET_USD: '10', AI_COST_PER_1K_TOKENS_USD: '1' }

  // 20k recorded tokens at $1 per 1k = $20, over the $10 ceiling.
  await assert.rejects(
    assertWithinDailySpendCeiling({ env, aggregate: async () => 20000 }),
    (err) => err.statusCode === 503 && err.code === 'AI_DAILY_SPEND_CEILING'
  )
  // Under the ceiling passes.
  const ok = await assertWithinDailySpendCeiling({ env, aggregate: async () => 5000 })
  assert.strictEqual(ok.enforced, true)
  assert.strictEqual(ok.exceeded, false)

  // No ceiling configured: disabled, no aggregate run.
  let ran = false
  const off = await assertWithinDailySpendCeiling({
    env: {}, aggregate: async () => { ran = true; return 0 },
  })
  assert.strictEqual(off.enforced, false)
  assert.strictEqual(ran, false)

  // Ceiling without a token price cannot be priced honestly: not
  // enforced, and no invented rate is used.
  const noRate = await assertWithinDailySpendCeiling({
    env: { DAILY_BUDGET_USD: '10' }, aggregate: async () => 999999,
  })
  assert.deepStrictEqual(noRate, { enforced: false, reason: 'rate-not-configured' })

  // Accounting failure fails closed instead of spending unchecked.
  await assert.rejects(
    assertWithinDailySpendCeiling({
      env, aggregate: async () => { throw new Error('db down') },
    }),
    (err) => err.statusCode === 503 && err.code === 'AI_SPEND_UNVERIFIED'
  )

  assert.strictEqual(
    evaluateSpend({ ceilingUsd: 10, ratePer1k: 0.5, recordedTokensToday: 20000 }).exceeded,
    true
  )
})

test('planner topic strings and count are capped before the AI prompt', () => {
  const future = new Date(Date.now() + 30 * 86400000).toISOString()
  const topics = Array.from({ length: 500 }, (_, i) => ({
    topic: `t${i}-${'x'.repeat(5000)}`,
    priority: 'high',
    hours: 2,
    source: 's'.repeat(5000),
  }))
  const clean = plannerService.validatePlanInput({
    examName: 'Finals', examDate: future, dailyTargetHours: 2, topics,
  })
  assert.strictEqual(clean.topics.length, 50)
  assert.ok(clean.topics.every((t) => t.topic.length <= 200 && t.source.length <= 200))
})

test('provider wiring: timeouts, no SDK retry multiplication, SSE heartbeat', () => {
  const groq = read('config/groq.js')
  assert.match(groq, /maxRetries: 0/)
  assert.match(groq, /timeout: AI_CALL_TIMEOUT_MS/)
  assert.match(groq, /AbortController/)
  assert.match(groq, /assertWithinDailySpendCeiling/)

  const gemini = read('services/ai/geminiService.js')
  assert.match(gemini, /generationConfig: \{ maxOutputTokens \}/)
  assert.match(gemini, /dedupeChain/)
  assert.match(gemini, /attemptBudget: budget/)

  const embedding = read('services/ai/embeddingService.js')
  assert.match(embedding, /AI_MAX_EMBED_CHUNKS_PER_NOTE/)
  assert.match(embedding, /withTimeout/)

  const chat = read('services/chatService.js')
  assert.match(chat, /heartbeat/)
  assert.match(chat, /AI_SSE_IDLE_TIMEOUT_MS/)

  const example = read('.env.example')
  for (const name of [
    'AI_CALL_TIMEOUT_MS', 'AI_MAX_ATTEMPTS_PER_REQUEST', 'AI_MAX_OUTPUT_TOKENS',
    'AI_MAX_EMBED_CHUNKS_PER_NOTE', 'DAILY_BUDGET_USD', 'AI_COST_PER_1K_TOKENS_USD',
  ]) {
    assert.ok(example.includes(name), `.env.example documents ${name}`)
  }
})
