const pdfParse = require('pdf-parse')

// Hard caps so a hostile or accidental file cannot turn one upload into
// unbounded CPU, memory, or downstream embedding work. Notes get the
// generous defaults; resume analysis passes tighter limits.
const DEFAULTS = {
  maxBytes: 20 * 1024 * 1024, // matches the largest multer limit (notes)
  maxPages: 200,
  maxTextChars: 500000,
  timeoutMs: 15000,
}

// A file that cannot be parsed is the caller's input problem, rejected
// before any AI call, so it is a 400 and any quota reserved for the
// request is refunded (see quotaGuard.refundIfEarly) instead of burning
// one of the day's units, which matters most for the 2/day resume limit.
// Oversize content is a 413, also refunded: nothing was consumed.
const invalidPdf = (message, statusCode = 400) =>
  Object.assign(new Error(message), { statusCode, refundQuota: true })

// The PDF header must appear near the start of the file (the spec allows
// leading junk, readers scan for it). Extension and MIME type are both
// client-supplied, so this is the first check that looks at real bytes.
const hasPdfMagic = (buffer) =>
  Buffer.isBuffer(buffer) && buffer.subarray(0, 1024).includes('%PDF-')

// parseFn is injectable for tests; production always uses pdf-parse.
exports.extractText = async (buffer, options = {}, parseFn = pdfParse) => {
  const { maxBytes, maxPages, maxTextChars, timeoutMs } = { ...DEFAULTS, ...options }

  if (!Buffer.isBuffer(buffer) || buffer.length === 0)
    throw invalidPdf('No file data received. Please upload a valid PDF file.')
  if (buffer.length > maxBytes)
    throw invalidPdf('This PDF is too large to process. Please upload a smaller file.', 413)
  if (!hasPdfMagic(buffer))
    throw invalidPdf('This file is not a valid PDF. Please upload a PDF file.')

  let result
  let timer
  try {
    // pdf-parse `max` stops rendering after that many pages, so a
    // thousand-page document is rejected from its page count without
    // paying to extract every page first. The timeout bounds how long
    // the request waits; a decompression bomb already inside the parser
    // cannot be killed from here, which is what the byte/page/text caps
    // above and below exist to contain.
    result = await Promise.race([
      parseFn(buffer, { max: maxPages + 1 }),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(invalidPdf('This PDF took too long to read. Please upload a smaller file.')),
          timeoutMs
        )
      }),
    ])
  } catch (err) {
    if (err.refundQuota) throw err
    throw invalidPdf('Could not read this PDF. Please upload a valid PDF file.')
  } finally {
    clearTimeout(timer)
  }

  if (result.numpages > maxPages)
    throw invalidPdf(
      `This PDF has ${result.numpages} pages, over the ${maxPages} page limit. Please upload a shorter document.`,
      413
    )
  if (!result.text?.trim())
    throw invalidPdf('Could not extract text from PDF. The file may be image-only.')
  if (result.text.length > maxTextChars)
    throw invalidPdf('This document is too large to process. Please upload a smaller file.', 413)
  return { text: result.text, pageCount: result.numpages }
}

exports.hasPdfMagic = hasPdfMagic
exports.PDF_LIMITS = DEFAULTS
