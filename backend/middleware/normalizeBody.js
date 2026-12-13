// Bodyless and non-object requests must reach route validators as
// {}, never as null/undefined/a bare string or number. Destructuring
// or reading fields off those used to 500 several routes (for
// example POST /api/quizzes/submit/:id with no body, or a JSON body
// of `null`). Validators then return their proper 400. Multipart
// bodies are set later by multer and are untouched here: this runs
// before multer and only normalizes what the JSON parser produced.
const normalizeBody = (req, _res, next) => {
  const body = req.body
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    req.body = {}
  }
  next()
}

module.exports = normalizeBody
