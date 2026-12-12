// Backwards-compatible shim. AI generation lives in services/ai/geminiService;
// keys and model names live in config/ai.js. New code should import those directly.
const { generateWithFallback } = require('../services/ai/geminiService')

module.exports = {
  generateWithFallback,
}
