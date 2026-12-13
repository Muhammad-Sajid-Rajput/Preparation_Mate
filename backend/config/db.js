const { logger } = require('../utils/logger')
const mongoose = require('mongoose')
const { EMBED_MODEL, EMBED_DIMENSIONS, VECTOR_INDEX_NAME } = require('./ai')

// Atlas Vector Search is a manual prerequisite: the index cannot be
// created by Mongoose. If it is missing or built for different
// dimensions, retrieval silently falls back to a manual scan, so warn
// loudly at startup. Non-Atlas MongoDB has no search indexes; that is
// also just a warning, because the manual fallback still works.
// Expected definition (Atlas UI or Data API, collection notechunks):
//   name: vector_index, type: vectorSearch
//   fields: embedding (vector, numDimensions = EMBED_DIMENSIONS,
//           similarity = cosine), userId (filter), noteId (filter),
//           embeddingModel (filter)
const checkVectorIndex = async (collection) => {
  try {
    const indexes = await collection.listSearchIndexes().toArray()
    const index = indexes.find((i) => i.name === VECTOR_INDEX_NAME)
    if (!index) {
      logger.warn('db_log', { message: `[db] Atlas vector index "${VECTOR_INDEX_NAME}" not found on notechunks. ` +
        `Chat retrieval will use the slower manual fallback. Create it in Atlas ` +
        `(type vectorSearch, path embedding, ${EMBED_DIMENSIONS} dimensions for ` +
        `${EMBED_MODEL}, cosine similarity, filters userId, noteId, embeddingModel). ` +
        'See backend/README.md.' })
      return { present: false }
    }
    const fields = index.latestDefinition?.fields || index.definition?.fields || []
    const vectorField = fields.find((f) => f.path === 'embedding' && f.type === 'vector')
    if (vectorField && vectorField.numDimensions !== EMBED_DIMENSIONS) {
      logger.warn('db_log', { message: `[db] Atlas vector index "${VECTOR_INDEX_NAME}" has ${vectorField.numDimensions} ` +
        `dimensions but ${EMBED_MODEL} produces ${EMBED_DIMENSIONS}. Retrieval will ` +
        'fall back to manual scan for mismatched chunks. Rebuild the index and re-embed notes.' })
      return { present: true, dimensionsMatch: false }
    }
    return { present: true, dimensionsMatch: true }
  } catch (err) {
    logger.warn('db_log', { message: `[db] Could not verify Atlas vector index "${VECTOR_INDEX_NAME}" (${err.message}). ` +
      'If this is not Atlas, chat retrieval uses the manual fallback.' })
    return { present: false, error: err.message }
  }
}

const connectDB = async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000, socketTimeoutMS: 45000 })
    logger.info('db_log', { message: 'MongoDB connected' })
    checkVectorIndex(mongoose.connection.collection('notechunks')).catch(() => {})
  } catch (err) {
    logger.error('db_log', { message: 'MongoDB connection error:', error: err.message })
    process.exit(1)
  }
}

connectDB.checkVectorIndex = checkVectorIndex
module.exports = connectDB
