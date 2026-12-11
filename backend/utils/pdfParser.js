const pdfParse = require('pdf-parse')

// A file that cannot be parsed is the caller's input problem, rejected
// before any AI call, so it is a 400 and any quota reserved for the
// request is refunded (see quotaGuard.refundIfEarly) instead of burning
// one of the day's units, which matters most for the 2/day resume limit.
const invalidPdf = (message) =>
  Object.assign(new Error(message), { statusCode: 400, refundQuota: true })

exports.extractText = async (buffer) => {
  let result
  try {
    result = await pdfParse(buffer)
  } catch (err) {
    throw invalidPdf('Could not read this PDF. Please upload a valid PDF file.')
  }
  if (!result.text?.trim())
    throw invalidPdf('Could not extract text from PDF. The file may be image-only.')
  return { text: result.text, pageCount: result.numpages }
}
