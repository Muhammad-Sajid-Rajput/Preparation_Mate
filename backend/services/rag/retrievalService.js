const { logger } = require('../../utils/logger')
const mongoose = require('mongoose');
const NoteChunk = require('../../models/NoteChunk');
const Note = require('../../models/Note');
const { cosineSimilarity } = require('./vectorService');
const { createLimiter } = require('../../utils/concurrency');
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
// Manual fallback bound. Each chunk carries a 3,072-dimension vector,
// so the old 2,000-chunk unsorted scan loaded tens of megabytes and
// cosine-scanned it on every chat message, multiplied by concurrent
// chats. 500 chunks (about five fully embedded notes) with a
// deterministic breadth-first order (chunk 0 of every note, then
// chunk 1, and so on) keeps coverage across notes instead of only
// the first note Mongo happened to return, and at most 2 scans run
// at once; further chats queue instead of multiplying the cost.
// Creating the Atlas vector_index removes this path almost entirely.
const MAX_MANUAL_SCAN = 500;
const manualScanLimiter = createLimiter(2);

// Ready-note IDs change rarely but were reloaded on every message.
// Cache them briefly per user; note create/ready/failed/delete and
// account deletion invalidate the entry, so the TTL is only a
// backstop for changes made outside this process.
const READY_NOTE_CACHE_TTL_MS = 15000;
const readyNoteCache = new Map();
const invalidateReadyNoteCache = (userId) => {
  if (userId) readyNoteCache.delete(String(userId));
  else readyNoteCache.clear();
};
exports.invalidateReadyNoteCache = invalidateReadyNoteCache;

const readyNoteIdsFor = async (userObjectId) => {
  const key = String(userObjectId);
  const cached = readyNoteCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.ids;
  const readyNotes = await Note.find({ userId: userObjectId, processingStatus: 'ready' })
    .select('_id').lean();
  const ids = readyNotes.map((n) => n._id);
  readyNoteCache.set(key, { ids, expiresAt: Date.now() + READY_NOTE_CACHE_TTL_MS });
  return ids;
};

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
    readyNoteIds = await readyNoteIdsFor(userObjectId);
    if (readyNoteIds.length === 0) return [];
  }

  if (!Array.isArray(queryEmbedding) || queryEmbedding.length === 0) return [];
  if (queryEmbedding.length !== EMBED_DIMENSIONS) {
    logger.warn('retrieval_service_log', { message: `[retrievalService] Query vector has ${queryEmbedding.length} dimensions, ` +
      `expected ${EMBED_DIMENSIONS} for ${EMBED_MODEL}. Only chunks with matching ` +
      'dimensions will be considered; check GEMINI_EMBED_MODEL/GEMINI_EMBED_DIMENSIONS.' });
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
    logger.error('retrieval_service_log', { message: '[retrievalService] Atlas Vector Search failed, using manual similarity:', error: err.message });
    chunks = [];
  }

  if (!chunks || chunks.length === 0) {
    // Bounded, sorted, concurrency-capped manual scan (see
    // MAX_MANUAL_SCAN). The version filter runs in Mongo so
    // incompatible-model vectors are never loaded; legacy chunks
    // without a stored model pass it and are judged by dimension in
    // isCompatibleChunk. One extra row is fetched so truncation is
    // detected and logged instead of silently incomplete.
    chunks = await manualScanLimiter.run(async () => {
      const query = { userId: userObjectId, noteId: { $in: readyNoteIds }, ...versionFilter };
      const scanned = await NoteChunk.find(query)
        .select('text chunkIndex noteId embedding embeddingModel embeddingDimensions')
        .sort({ chunkIndex: 1, noteId: 1 })
        .limit(MAX_MANUAL_SCAN + 1)
        .maxTimeMS(10000)
        .lean();
      if (scanned.length > MAX_MANUAL_SCAN) {
        logger.warn('retrieval_service_log', { message: `[retrievalService] Manual vector scan truncated at ${MAX_MANUAL_SCAN} chunks ` +
          `for user ${userObjectId}; create the Atlas ${VECTOR_INDEX_NAME} for full coverage.` });
        scanned.length = MAX_MANUAL_SCAN;
      }
      return scanned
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
    });
  }

  return chunks;
};

exports._test = { MAX_MANUAL_SCAN, manualScanLimiter, readyNoteCache, READY_NOTE_CACHE_TTL_MS };

