const mongoose = require('mongoose');
const NoteChunk = require('../../models/NoteChunk');
const Note = require('../../models/Note');
const { cosineSimilarity } = require('./vectorService');
const { EMBED_MODEL, EMBED_DIMENSIONS, VECTOR_INDEX_NAME } = require('../../config/ai');

// Embedding version guard: vectors from a different model or with a
// different dimension are not comparable to the query vector, so they
// are excluded rather than silently producing meaningless scores.
// Legacy chunks have no stored model; they are accepted only when
// their dimension matches the query vector, and should be re-embedded.
const isCompatibleChunk = (chunk, queryEmbedding) => {
  if (!Array.isArray(queryEmbedding) || queryEmbedding.length === 0) return false;
  if (chunk.embeddingModel && chunk.embeddingModel !== EMBED_MODEL) return false;
  const dims = chunk.embeddingDimensions
    || (Array.isArray(chunk.embedding) ? chunk.embedding.length : null);
  if (dims && dims !== queryEmbedding.length) return false;
  return true;
};
exports.isCompatibleChunk = isCompatibleChunk;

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

  // Ready notes only. Chunks are written before the summary step, so a
  // pending or failed note can hold chunks; retrieving them would ground
  // answers in a document the user was told failed, or deleted content
  // whose cleanup has not landed yet.
  let readyNoteIds;
  if (noteId) {
    const ready = await Note.exists({
      _id: noteId, userId: userObjectId, processingStatus: 'ready',
    });
    if (!ready) return [];
    readyNoteIds = [new mongoose.Types.ObjectId(noteId.toString())];
  } else {
    const readyNotes = await Note.find({ userId: userObjectId, processingStatus: 'ready' })
      .select('_id').lean();
    if (readyNotes.length === 0) return [];
    readyNoteIds = readyNotes.map((n) => n._id);
  }

  if (!Array.isArray(queryEmbedding) || queryEmbedding.length === 0) return [];
  if (queryEmbedding.length !== EMBED_DIMENSIONS) {
    console.warn(
      `[retrievalService] Query vector has ${queryEmbedding.length} dimensions, ` +
      `expected ${EMBED_DIMENSIONS} for ${EMBED_MODEL}. Only chunks with matching ` +
      'dimensions will be considered; check GEMINI_EMBED_MODEL/GEMINI_EMBED_DIMENSIONS.'
    );
  }
  const versionFilter = {
    $or: [
      { embeddingModel: { $eq: EMBED_MODEL } },
      { embeddingModel: { $exists: false } },
    ],
  };
  const filter = { userId: { $eq: userObjectId }, noteId: { $in: readyNoteIds }, ...versionFilter };

  let chunks = [];
  try {
    chunks = await NoteChunk.aggregate([
      {
        $vectorSearch: {
          index: VECTOR_INDEX_NAME,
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
          embeddingModel: 1,
          embeddingDimensions: 1,
          score: { $meta: 'vectorSearchScore' },
        },
      },
    ]);
    chunks = chunks.filter((c) =>
      (typeof c.score !== 'number' || c.score >= MIN_ATLAS_SCORE)
      && isCompatibleChunk(c, queryEmbedding));
  } catch (err) {
    console.error('[retrievalService] Atlas Vector Search failed, using manual similarity:', err.message);
    chunks = [];
  }

  if (!chunks || chunks.length === 0) {
    // Version guard applied per chunk below (isCompatibleChunk), so
    // legacy chunks without a stored model are judged by dimension.
    const query = { userId: userObjectId, noteId: { $in: readyNoteIds } };
    const allChunks = await NoteChunk.find(query)
      .select('text chunkIndex noteId embedding embeddingModel embeddingDimensions')
      .limit(MAX_MANUAL_SCAN)
      .lean();
    chunks = allChunks
      .filter((chunkDoc) => isCompatibleChunk(chunkDoc, queryEmbedding))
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
