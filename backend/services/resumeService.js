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
  const { text } = await pdfParser.extractText(fileBuffer, {
    maxBytes: 5 * 1024 * 1024, maxPages: 20, maxTextChars: 50000, timeoutMs: 10000,
  })

  let analysis = null

  try {
    // Score-bearing prompt: resume and job description are delimited
    // data, so text inside the resume cannot instruct the reviewer
    // to raise its own score. Scores are range-validated below.
    const prompt = `Perform an ATS match review on the candidate resume in the data block.
Target Role: ${targetRole}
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
  "missingKeywords": Array<{ keyword: string, priority: 'high' | 'medium' }>,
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
    console.error('Resume ATS analysis failed:', err.message)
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
      .map((k) => ({ keyword: k.keyword.slice(0, 100), priority: k.priority === 'high' ? 'high' : 'medium' }))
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
    reviewVersion: 1
    })
  } catch (err) {
    await fileUploader.deleteFile(uploaded.publicId, uploaded.resourceType, uploaded.deliveryType).catch(() => {})
    throw err
  }

  // Format to match frontend expected fields
  const reviewObj = review.toObject()
  reviewObj.id = reviewObj._id.toString()
  reviewObj.fileName = fileName
  reviewObj.createdAt = review.createdAt

  // Increment user's resume count limit & streak using centralized model method
  await ResumeReview.db.model('User').recordActivityFor(userId).catch(() => {})

  return reviewObj
}
