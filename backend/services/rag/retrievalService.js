const mongoose = require('mongoose');
const NoteChunk = require('../../models/NoteChunk');
const { cosineSimilarity } = require('./vectorService');

// Atlas $vectorSearch with cosine similarity reports score as (1 + cosine) / 2,
// so 0.65 here corresponds to a raw cosine of about 0.30, the manual threshold.
const MIN_ATLAS_SCORE = 0.65;
const MIN_COSINE_SCORE = 0.30;
const MAX_MANUAL_SCAN = 2000;

/**
 * Retrieve the most relevant chunks for a query, scoped to one user.
 * Tries Atlas vector search first; on failure or no relevant results, falls
 * back to manual cosine similarity over the user's chunks. Chunks below the
 * relevance threshold are never returned, so callers do not cite weak matches
 * as grounding.
 */
exports.retrieveRelevantChunks = async (userId, noteId, queryEmbedding, opts = {}) => {
  const { limit = 5 } = opts;
  const userObjectId = new mongoose.Types.ObjectId(userId.toString());
  const filter = { userId: { $eq: userObjectId } };
  if (noteId) filter.noteId = { $eq: new mongoose.Types.ObjectId(noteId.toString()) };

  let chunks = [];
  try {
    chunks = await NoteChunk.aggregate([
      {
        $vectorSearch: {
          index: 'vector_index',
          path: 'embedding',
          queryVector: queryEmbedding,
          numCandidates: 100,
          limit,
          filter,
        },
      },
      {
        $project: {
          text: 1,
          chunkIndex: 1,
          noteId: 1,
          score: { $meta: 'vectorSearchScore' },
        },
      },
    ]);
    chunks = chunks.filter((c) => typeof c.score !== 'number' || c.score >= MIN_ATLAS_SCORE);
  } catch (err) {
    console.error('[retrievalService] Atlas Vector Search failed, using manual similarity:', err.message);
    chunks = [];
  }

  if (!chunks || chunks.length === 0) {
    const query = { userId: userObjectId };
    if (noteId) query.noteId = new mongoose.Types.ObjectId(noteId.toString());
    const allChunks = await NoteChunk.find(query)
      .select('text chunkIndex noteId embedding')
      .limit(MAX_MANUAL_SCAN)
      .lean();
    chunks = allChunks
      .map((chunkDoc) => ({
        text: chunkDoc.text,
        chunkIndex: chunkDoc.chunkIndex,
        noteId: chunkDoc.noteId,
        score: cosineSimilarity(chunkDoc.embedding, queryEmbedding),
      }))
      .filter((c) => c.score >= MIN_COSINE_SCORE)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  return chunks;
};

exports.MIN_ATLAS_SCORE = MIN_ATLAS_SCORE;
exports.MIN_COSINE_SCORE = MIN_COSINE_SCORE;
