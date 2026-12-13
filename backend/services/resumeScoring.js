// Deterministic half of the hybrid ATS score. Everything here is
// plain code over extracted text: repeatable, explainable, and free.
// The AI model only contributes the judgement component; it never
// invents the final score on its own.

const STOPWORDS = new Set(('a an and are as at be by for from in into is it of on or our that the their this to we will with you your ' +
  'ability able across also an and apply based best candidate candidates day days description detail details develop development ' +
  'duties eager employer employment ensure environment excellent experience experienced following good great help high ideal ' +
  'including individual join key knowledge level looking minimum must need new opportunity passion please plus preferred ' +
  'proven qualifications qualified quality related relevant requirements required responsibilities responsibility role ' +
  'seeking daily needed skills strong successful support team teams understanding using various well work working years year').split(' '))

// Basic synonym folding so "JS" in a resume matches "JavaScript" in
// a job description and the other way round.
const SYNONYMS = {
  js: 'javascript', 'react.js': 'react', reactjs: 'react', 'node.js': 'node', nodejs: 'node',
  ts: 'typescript', 'vue.js': 'vue', vuejs: 'vue', 'next.js': 'nextjs', 'nest.js': 'nestjs',
  postgres: 'postgresql', mongo: 'mongodb', k8s: 'kubernetes', ml: 'machine learning',
  ai: 'artificial intelligence', rn: 'registered nurse', cpr: 'cpr', bls: 'bls',
  ms: 'microsoft', 'ms excel': 'excel', 'ms word': 'word', powerpoint: 'powerpoint',
  seo: 'seo', crm: 'crm', erp: 'erp', cad: 'cad', gaap: 'gaap', ifrs: 'ifrs',
}

const normalize = (text) => String(text || '')
  .toLowerCase()
  .replace(/\b(react|node|vue|next|nest)\.js\b/g, '$1')
  .replace(/\./g, ' ')
  .replace(/[‘’]/g, "'")
  .replace(/[^a-z0-9+#/\s-]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()

const foldSynonyms = (normalized) => {
  let out = ` ${normalized} `
  for (const [from, to] of Object.entries(SYNONYMS)) {
    if (from === to) continue
    out = out.split(` ${from} `).join(` ${to} `)
  }
  return out.trim()
}

const tokens = (text) => foldSynonyms(normalize(text))
  .split(' ')
  .map((t) => t.replace(/^[./-]+|[./-]+$/g, ''))
  .filter((t) => t.length >= 2 && !STOPWORDS.has(t) && !/^\d+$/.test(t))

// Keyword candidates from a job description: repeated content words
// and two-word phrases, ranked by frequency. Phrases matter because
// "project management" is a skill, "project" alone is noise.
function extractKeywords(jobDescription, targetRole) {
  const source = jobDescription && jobDescription.trim() ? jobDescription : targetRole || ''
  const counts = new Map()
  const bump = (term, weight) => counts.set(term, (counts.get(term) || 0) + weight)
  // Bigrams only inside a clause, so list neighbours like
  // "care, medication" never become a fake phrase skill.
  for (const segment of String(source).split(/[.,;:!?\n()]/)) {
    const toks = tokens(segment)
    toks.forEach((t) => bump(t, 1))
    for (let i = 0; i + 1 < toks.length; i += 1) bump(`${toks[i]} ${toks[i + 1]}`, 1.5)
  }
  const roleToks = new Set(tokens(targetRole || ''))
  roleToks.forEach((t) => bump(t, 2))
  return [...counts.entries()]
    .filter(([term, count]) => {
      if (!jobDescription || roleToks.has(term)) return true
      // Phrases must repeat to count as skills, not sentence glue.
      return term.includes(' ') ? count >= 3 : count >= 1
    })
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 30)
    .map(([term, count]) => ({ term, count }))
}

function keywordAnalysis(resumeText, jobDescription, targetRole) {
  const hasJobDescription = Boolean(jobDescription && jobDescription.trim())
  const keywords = extractKeywords(jobDescription, targetRole)
  const haystack = ` ${foldSynonyms(normalize(resumeText))} `
  const matched = []
  const missing = []
  for (const { term, count } of keywords) {
    const hit = haystack.includes(` ${term} `) || haystack.includes(` ${term}s `)
    const entry = { keyword: term, priority: count >= 3 ? 'high' : 'medium' }
    ;(hit ? matched : missing).push(entry)
  }
  const total = keywords.length
  const weightedTotal = keywords.reduce((s, k) => s + k.count, 0)
  const weightedMatched = keywords
    .filter((k) => matched.some((m) => m.keyword === k.term))
    .reduce((s, k) => s + k.count, 0)
  const score = total === 0 ? null : Math.round((weightedMatched / weightedTotal) * 100)
  return {
    score,
    basis: hasJobDescription ? 'job-description' : 'target-role-only',
    matchedKeywords: matched.map((m) => m.keyword),
    missingKeywords: missing,
    keywordsChecked: total,
  }
}

const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 }
const monthIndex = (year, month) => year * 12 + month

// Employment date ranges like "Jan 2020 - Mar 2022", "2020 - 2022",
// "06/2021 to Present". Returns merged ranges, total months covered,
// and gaps longer than three months between ranges.
function experienceAnalysis(resumeText, now = new Date()) {
  const text = String(resumeText || '')
  const ranges = []
  const monthYear = /(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{4})\s*(?:-|\u2013|\u2014|to)\s*(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{4})|(present|current|now|ongoing))/gi
  let m
  while ((m = monthYear.exec(text)) !== null) {
    const start = monthIndex(Number(m[2]), MONTHS[m[1].toLowerCase()])
    const end = m[5] ? monthIndex(now.getFullYear(), now.getMonth()) : monthIndex(Number(m[4]), MONTHS[m[3].toLowerCase()])
    if (end >= start && start > monthIndex(1950, 0)) ranges.push({ start, end })
  }
  const numeric = /\b(0?[1-9]|1[0-2])[/.](\d{4})\s*(?:-|\u2013|\u2014|to)\s*(?:(0?[1-9]|1[0-2])[/.](\d{4})|(present|current|now|ongoing))/gi
  while ((m = numeric.exec(text)) !== null) {
    const start = monthIndex(Number(m[2]), Number(m[1]) - 1)
    const end = m[5] ? monthIndex(now.getFullYear(), now.getMonth()) : monthIndex(Number(m[4]), Number(m[3]) - 1)
    if (end >= start && start > monthIndex(1950, 0)) ranges.push({ start, end })
  }
  if (ranges.length === 0) {
    const yearOnly = /\b(19|20)\d{2}\s*(?:-|\u2013|\u2014|to)\s*((?:19|20)\d{2}|present|current|now)\b/gi
    while ((m = yearOnly.exec(text)) !== null) {
      const startYear = Number(m[0].slice(0, 4))
      const endYear = /present|current|now/i.test(m[2]) ? now.getFullYear() : Number(m[2])
      if (endYear >= startYear) ranges.push({ start: monthIndex(startYear, 0), end: monthIndex(endYear, 11) })
    }
  }
  ranges.sort((a, b) => a.start - b.start)
  const merged = []
  for (const r of ranges) {
    const last = merged[merged.length - 1]
    if (last && r.start <= last.end + 1) last.end = Math.max(last.end, r.end)
    else merged.push({ ...r })
  }
  const fmt = (idx) => {
    const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    return `${names[idx % 12]} ${Math.floor(idx / 12)}`
  }
  const gaps = []
  for (let i = 1; i < merged.length; i += 1) {
    const gapMonths = merged[i].start - merged[i - 1].end - 1
    if (gapMonths > 3) gaps.push({ from: fmt(merged[i - 1].end), to: fmt(merged[i].start), months: gapMonths })
  }
  const totalMonths = merged.reduce((s, r) => s + (r.end - r.start + 1), 0)
  let score
  if (merged.length === 0) score = 40 // no dated history found: unknown, not zero
  else {
    score = 65 + 5
    if (totalMonths >= 24) score += 15
    else if (totalMonths >= 12) score += 10
    else if (totalMonths >= 6) score += 5
    score -= gaps.reduce((s, g) => s + Math.min(15, Math.round(g.months / 2)), 0)
    score = Math.max(10, Math.min(100, score))
  }
  return {
    score,
    totalMonths,
    rangesFound: merged.length,
    gaps,
    datedHistoryFound: merged.length > 0,
  }
}

function formattingAnalysis(resumeText, parsedPreview) {
  const text = String(resumeText || '')
  const words = text.split(/\s+/).filter(Boolean).length
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  const bulletLines = lines.filter((l) => /^[•\-*·▪]/.test(l))
  const quantified = bulletLines.filter((l) => /\d/.test(l)).length
  const sections = parsedPreview?.sectionsDetected || []
  const checks = [
    { label: 'Email address found', passed: Boolean(parsedPreview?.hasEmail), points: 15 },
    { label: 'Phone number found', passed: Boolean(parsedPreview?.hasPhone), points: 10 },
    { label: 'Experience section', passed: sections.includes('Experience'), points: 15 },
    { label: 'Education section', passed: sections.includes('Education'), points: 10 },
    { label: 'Skills section', passed: sections.includes('Skills'), points: 15 },
    { label: 'Summary section', passed: sections.includes('Summary'), points: 10 },
    { label: 'Bullet points used', passed: bulletLines.length >= 3, points: 10 },
    { label: 'Bullets with numbers or results', passed: quantified >= 2, points: 10 },
    { label: 'Length 300 to 1200 words', passed: words >= 300 && words <= 1200, points: 5 },
  ]
  const score = checks.reduce((s, c) => s + (c.passed ? c.points : 0), 0)
  const pages = parsedPreview?.pageCount
  const length = typeof pages === 'number'
    ? (pages <= 2 ? 'Optimal' : 'Too long')
    : (words < 200 ? 'Too short' : words > 1500 ? 'Too long' : 'Optimal')
  return { score, checks, wordCount: words, bulletCount: bulletLines.length, length, format: score >= 60 ? 'Good' : 'Needs work' }
}

// Transparent weighted blend. With a job description, keyword match
// carries the most weight. Without one, keyword evidence is thin
// (role words only), so judgement and formatting carry more.
const WEIGHTS = {
  withJobDescription: { keyword: 40, experience: 20, formatting: 15, aiJudgement: 25 },
  withoutJobDescription: { keyword: 15, experience: 25, formatting: 25, aiJudgement: 35 },
}

function blendScore({ keyword, experience, formatting, aiJudgement, hasJobDescription }) {
  const weights = hasJobDescription ? WEIGHTS.withJobDescription : WEIGHTS.withoutJobDescription
  const parts = [
    ['keyword', keyword], ['experience', experience],
    ['formatting', formatting], ['aiJudgement', aiJudgement],
  ].filter(([, v]) => typeof v === 'number' && Number.isFinite(v))
  const totalWeight = parts.reduce((s, [k]) => s + weights[k], 0)
  const finalScore = totalWeight === 0 ? null
    : Math.round(parts.reduce((s, [k, v]) => s + v * weights[k], 0) / totalWeight)
  return { finalScore, weights }
}

module.exports = {
  normalize, tokens, extractKeywords, keywordAnalysis,
  experienceAnalysis, formattingAnalysis, blendScore, WEIGHTS,
}
