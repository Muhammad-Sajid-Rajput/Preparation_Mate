const { logger } = require('../utils/logger')
const ResumeReview = require('../models/ResumeReview')
const pdfParser = require('../utils/pdfParser')
const fileUploader = require('./storage/cloudinaryService')
const { generateWithFallback } = require('./ai/geminiService')
const { delimitUntrusted, DATA_ONLY_INSTRUCTION } = require('../utils/promptData')
const scoring = require('./resumeScoring')

exports.analyzeResume = async (userId, fileBuffer, fileName, targetRole, jobDescription) => {
  targetRole = typeof targetRole === 'string' ? targetRole.trim().slice(0, 200) : ''
  jobDescription = typeof jobDescription === 'string' ? jobDescription.slice(0, 10000) : ''
  if (!targetRole) throw Object.assign(new Error('Target role is required'), { statusCode: 400, refundQuota: true })
  // 1. Extract text first, so failures never leave an uploaded orphan.
  // A resume is a few pages; cap parse work and extracted text well
  // below the note limits. The prompt only uses the first 10000 chars.
  const { text, pageCount } = await pdfParser.extractText(fileBuffer, {
    maxBytes: 5 * 1024 * 1024, maxPages: 20, maxTextChars: 50000, timeoutMs: 10000,
  })

  // Deterministic components first: keyword match, employment gaps,
  // and formatting are computed in code, not estimated by the model.
  const parsedPreviewEarly = exports.buildParsedPreview(text, pageCount)
  const keyword = scoring.keywordAnalysis(text, jobDescription, targetRole)
  const experience = scoring.experienceAnalysis(text)
  const formatting = scoring.formattingAnalysis(text, parsedPreviewEarly)
  const findings = {
    keywordScore: keyword.score, keywordBasis: keyword.basis,
    matchedKeywords: keyword.matchedKeywords,
    missingKeywords: keyword.missingKeywords.map((k) => k.keyword),
    experienceMonths: experience.totalMonths, employmentGaps: experience.gaps,
    formattingScore: formatting.score,
    failedFormatChecks: formatting.checks.filter((c) => !c.passed).map((c) => c.label),
  }

  let analysis = null

  try {
    // Score-bearing prompt: resume and job description are delimited
    // data, so text inside the resume cannot instruct the reviewer
    // to raise its own score. Scores are range-validated below.
    const prompt = `Perform the judgement part of a hybrid ATS review on the candidate resume in the data block. Keyword matching, employment gaps, and formatting were already computed deterministically and are given below as findings. Do not recompute or contradict them. Your judgementScore covers only relevance of experience, wording quality, and achievement strength for the target role. The final score is a weighted blend computed in code, not by you.
Deterministic findings (JSON): ${JSON.stringify(findings)} The target role can be in any field, for example healthcare, sales, engineering, education, finance, hospitality, or software. Judge keywords and strengths against that field only, and do not assume a software or technology role.
Target role is in this data block:\n${delimitUntrusted('target role', targetRole)}
${DATA_ONLY_INSTRUCTION}

${delimitUntrusted('job description', jobDescription || 'Not provided')}

Return ONLY a valid JSON object matching this exact structure:
{
  "judgementScore": number, // 0 to 100, relevance and wording only
  "strengths": string[], // top 3 strengths
  "weaknesses": string[], // top 3 weaknesses
  "missingKeywordPlacements": Array<{ keyword: string, placement: 'skills' | 'experience' | 'summary' | 'projects' }>, // only keywords from the findings list
  "recommendations": Array<{ before: string, after: string }>
}

${delimitUntrusted('candidate resume', text.substring(0, 10000))}`

    const { text: responseTextRaw } = await generateWithFallback(prompt, { 
      forceQuality: true,
      userId,
      endpoint: '/career/resume/analyze',
      feature: 'resume'
    })
    let responseText = responseTextRaw.trim()
    if (responseText.startsWith('```json')) {
      responseText = responseText.substring(7, responseText.length - 3).trim()
    } else if (responseText.startsWith('```')) {
      responseText = responseText.substring(3, responseText.length - 3).trim()
    }
    analysis = JSON.parse(responseText)
  } catch (err) {
    logger.error('resume_service_log', { message: 'Resume ATS analysis failed:', error: err.message })
    throw Object.assign(
      new Error('AI resume analysis is unavailable right now. Please try again.'),
      { statusCode: 502 }
    )
  }

  const clampScore = (v) => Math.min(100, Math.max(0, Math.round(v)))
  const strArray = (v) => (Array.isArray(v) ? v.filter((s) => typeof s === 'string').slice(0, 10).map((s) => s.slice(0, 500)) : [])
  const judgementRaw = analysis?.judgementScore ?? analysis?.atsScore
  if (!analysis || typeof judgementRaw !== 'number' || !Number.isFinite(judgementRaw)) {
    throw Object.assign(
      new Error('AI resume analysis returned an invalid result. Please try again.'),
      { statusCode: 502 }
    )
  }
  const aiJudgement = clampScore(judgementRaw)
  const { finalScore, weights } = scoring.blendScore({
    keyword: keyword.score, experience: experience.score,
    formatting: formatting.score, aiJudgement,
    hasJobDescription: Boolean(jobDescription.trim()),
  })
  const placements = new Map((Array.isArray(analysis.missingKeywordPlacements) ? analysis.missingKeywordPlacements : [])
    .filter((k) => typeof k?.keyword === 'string')
    .map((k) => [k.keyword.toLowerCase(), ['skills', 'experience', 'summary', 'projects'].includes(k.placement) ? k.placement : null]))
  analysis = {
    atsScore: finalScore,
    keywordMatch: keyword.score,
    format: formatting.format,
    length: formatting.length,
    strengths: strArray(analysis.strengths),
    weaknesses: strArray(analysis.weaknesses),
    missingKeywords: keyword.missingKeywords.slice(0, 20).map((k) => ({
      keyword: k.keyword, priority: k.priority,
      placement: placements.get(k.keyword.toLowerCase()) || null,
    })),
    recommendations: (Array.isArray(analysis.recommendations) ? analysis.recommendations : [])
      .filter((r) => typeof r?.before === 'string' && typeof r?.after === 'string').slice(0, 10)
      .map((r) => ({ before: r.before.slice(0, 1000), after: r.after.slice(0, 1000) })),
    scoreBreakdown: {
      basis: keyword.basis,
      weights,
      keyword: { score: keyword.score, matchedKeywords: keyword.matchedKeywords, keywordsChecked: keyword.keywordsChecked },
      experience: {
        score: experience.score, totalMonths: experience.totalMonths,
        rangesFound: experience.rangesFound, datedHistoryFound: experience.datedHistoryFound,
        gaps: experience.gaps,
      },
      formatting: {
        score: formatting.score, wordCount: formatting.wordCount,
        bulletCount: formatting.bulletCount, checks: formatting.checks,
      },
      aiJudgement: { score: aiJudgement },
    },
  }

  const parsedPreview = exports.buildParsedPreview(text, pageCount)
  const previous = await ResumeReview.findOne({ userId })
    .sort({ createdAt: -1 }).select('atsScore keywordMatch targetRole createdAt').lean().catch(() => null)

  // Upload only after analysis succeeds (private, authenticated delivery).
  const uploaded = await fileUploader.uploadFile(fileBuffer, 'resumes', fileName)
  let review
  try {
    review = await ResumeReview.create({
    userId,
    fileUrl: uploaded.url,
    publicId: uploaded.publicId,
    resourceType: uploaded.resourceType,
    deliveryType: uploaded.deliveryType,
    targetRole,
    atsScore: analysis.atsScore,
    keywordMatch: analysis.keywordMatch,
    format: analysis.format,
    length: analysis.length,
    strengths: analysis.strengths,
    weaknesses: analysis.weaknesses,
    missingKeywords: analysis.missingKeywords,
    recommendations: analysis.recommendations,
    parsedPreview,
    scoreBreakdown: analysis.scoreBreakdown,
    reviewVersion: 2
    })
  } catch (err) {
    await fileUploader.deleteFile(uploaded.publicId, uploaded.resourceType, uploaded.deliveryType).catch(() => {})
    throw err
  }

  // Format to match frontend expected fields. Storage internals
  // stay server-side; the signed fileUrl is all the client needs.
  const reviewObj = review.toObject()
  delete reviewObj.publicId
  delete reviewObj.resourceType
  delete reviewObj.deliveryType
  reviewObj.id = reviewObj._id.toString()
  reviewObj.fileName = fileName
  reviewObj.role = targetRole
  reviewObj.jobDescriptionProvided = Boolean(jobDescription)
  reviewObj.previous = previous ? {
    atsScore: previous.atsScore ?? null,
    keywordMatch: previous.keywordMatch ?? null,
    targetRole: previous.targetRole,
    createdAt: previous.createdAt,
  } : null
  reviewObj.createdAt = review.createdAt

  // Increment user's resume count limit & streak using centralized model method
  await ResumeReview.db.model('User').recordActivityFor(userId).catch(() => {})

  return reviewObj
}

// Real parser facts only: counts, detected section headings, and
// presence flags. Contact values themselves are never stored here.
exports.buildParsedPreview = (text, pageCount) => {
  const body = typeof text === 'string' ? text : ''
  const sectionPatterns = [
    ['Summary', /\b(summary|objective|profile)\b/i],
    ['Experience', /\b(experience|employment|work history)\b/i],
    ['Education', /\beducation\b/i],
    ['Skills', /\b(skills|technologies|tech stack)\b/i],
    ['Projects', /\bprojects?\b/i],
    ['Certifications', /\b(certifications?|certificates?)\b/i],
  ]
  return {
    pageCount: typeof pageCount === 'number' ? pageCount : null,
    extractedChars: body.length,
    sectionsDetected: sectionPatterns.filter(([, re]) => re.test(body)).map(([name]) => name),
    hasEmail: /[^\s@]+@[^\s@]+\.[^\s@]+/.test(body),
    hasPhone: /(?:\+?\d[\d\s-]{7,}\d)/.test(body),
    hasLinkedIn: /linkedin\.com/i.test(body),
    hasGitHub: /github\.com/i.test(body),
  }
}
