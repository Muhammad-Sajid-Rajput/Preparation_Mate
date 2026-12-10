const ResumeReview = require('../models/ResumeReview')
const pdfParser = require('../utils/pdfParser')
const fileUploader = require('./storage/cloudinaryService')
const { generateWithFallback } = require('./ai/geminiService')

exports.analyzeResume = async (userId, fileBuffer, fileName, targetRole, jobDescription) => {
  // 1. Extract text first, so failures never leave an uploaded orphan.
  const { text } = await pdfParser.extractText(fileBuffer)

  let analysis = null

  try {
    const prompt = `Perform an ATS match review on this candidate resume.
Target Role: ${targetRole}
Job Description: ${jobDescription || 'Not provided'}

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

Candidate Resume Text:
${text.substring(0, 10000)}`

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
  const User = ResumeReview.db.model('User')
  const user = await User.findById(userId)
  if (user) {
    user.recordActivity()
    await user.save()
  }

  return reviewObj
}
