const { logger } = require('../utils/logger')
const ResumeReview = require('../models/ResumeReview')
const pdfParser = require('../utils/pdfParser')
const fileUploader = require('./storage/cloudinaryService')
const { generateWithFallback } = require('./ai/geminiService')
const { delimitUntrusted, DATA_ONLY_INSTRUCTION } = require('../utils/promptData')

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

  let analysis = null

  try {
    // Score-bearing prompt: resume and job description are delimited
    // data, so text inside the resume cannot instruct the reviewer
    // to raise its own score. Scores are range-validated below.
    const prompt = `Perform an ATS match review on the candidate resume in the data block. The target role can be in any field, for example healthcare, sales, engineering, education, finance, hospitality, or software. Judge keywords and strengths against that field only, and do not assume a software or technology role.
Target role is in this data block:\n${delimitUntrusted('target role', targetRole)}
${DATA_ONLY_INSTRUCTION}

${delimitUntrusted('job description', jobDescription || 'Not provided')}

Return ONLY a valid JSON object matching this exact structure:
{
  "atsScore": number, // 0 to 100
  "keywordMatch": number, // percentage 0 to 100
  "format": "Good" | "Needs work",
  "length": "Optimal" | "Too long" | "Too short",
  "strengths": string[], // top 3 strengths
  "weaknesses": string[], // top 3 weaknesses
  "missingKeywords": Array<{ keyword: string, priority: 'high' | 'medium', placement: 'skills' | 'experience' | 'summary' | 'projects' }>,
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
  if (analysis && typeof analysis.atsScore === 'number' && Number.isFinite(analysis.atsScore)) {
    analysis.atsScore = clampScore(analysis.atsScore)
    analysis.keywordMatch = typeof analysis.keywordMatch === 'number' && Number.isFinite(analysis.keywordMatch)
      ? clampScore(analysis.keywordMatch) : null
    // Unknown stays unknown: no default passing grade when the model
    // omits or garbles these fields.
    analysis.format = ['Good', 'Needs work'].includes(analysis.format) ? analysis.format : null
    analysis.length = ['Optimal', 'Too long', 'Too short'].includes(analysis.length) ? analysis.length : null
    analysis.strengths = strArray(analysis.strengths)
    analysis.weaknesses = strArray(analysis.weaknesses)
    analysis.missingKeywords = (Array.isArray(analysis.missingKeywords) ? analysis.missingKeywords : [])
      .filter((k) => typeof k?.keyword === 'string').slice(0, 20)
      .map((k) => ({ keyword: k.keyword.slice(0, 100), priority: k.priority === 'high' ? 'high' : 'medium', placement: ['skills','experience','summary','projects'].includes(k.placement) ? k.placement : null }))
    analysis.recommendations = (Array.isArray(analysis.recommendations) ? analysis.recommendations : [])
      .filter((r) => typeof r?.before === 'string' && typeof r?.after === 'string').slice(0, 10)
      .map((r) => ({ before: r.before.slice(0, 1000), after: r.after.slice(0, 1000) }))
  }
  if (!analysis || typeof analysis.atsScore !== 'number') {
    throw Object.assign(
      new Error('AI resume analysis returned an invalid result. Please try again.'),
      { statusCode: 502 }
    )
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
    reviewVersion: 1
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
