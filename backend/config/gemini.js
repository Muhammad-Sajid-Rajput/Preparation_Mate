// Backwards-compatible shim. AI generation lives in services/ai/geminiService
// and embeddings in services/ai/embeddingService; keys and model names live
// in config/ai.js. New code should import those directly.
const { generateWithFallback, generateStream } = require('../services/ai/geminiService')
const { embedText, embedTexts } = require('../services/ai/embeddingService')
const { FLASH_MODEL, PRO_MODEL } = require('./ai')

module.exports = {
  generateWithFallback,
  generateStream,
  embedText,
  embedTexts,
  FLASH: FLASH_MODEL,
  PRO: PRO_MODEL,
}
