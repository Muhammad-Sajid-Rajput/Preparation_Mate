const { logger } = require('../../utils/logger')
const crypto = require('crypto');
const cloudinary = require('../../config/cloudinary');

// Uploaded notes and resumes are private user documents. New uploads use
// Cloudinary "authenticated" delivery with a random public ID, so the stored
// URL alone grants no access. Reads go through getSignedUrl(), which mints a
// short-lived signed URL for the authenticated owner request. Records created
// before this change have deliveryType 'public' (the schema default) and keep
// their stored fileUrl so old notes keep working; re-uploading makes them private.
const SIGNED_URL_TTL_SECONDS = 60 * 60;
// Storage calls must not hang a request (or account deletion)
// forever. The SDK timeout option is passed through, and a promise
// race backstops it in case the SDK ignores it.
const UPLOAD_TIMEOUT_MS = 30000;
const DELETE_TIMEOUT_MS = 15000;
exports.UPLOAD_TIMEOUT_MS = UPLOAD_TIMEOUT_MS;
exports.DELETE_TIMEOUT_MS = DELETE_TIMEOUT_MS;

const withStorageTimeout = (promise, timeoutMs, label) => {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(
      new Error(`Storage ${label} timed out. Please try again.`),
      { statusCode: 504, code: 'STORAGE_TIMEOUT' }
    )), timeoutMs);
    if (timer.unref) timer.unref();
  });
  return Promise.race([Promise.resolve(promise), timeout])
    .finally(() => clearTimeout(timer));
};

function resourceTypeFor(filename) {
  return filename.toLowerCase().endsWith('.pdf') ? 'image' : 'raw';
}

exports.getSignedUrl = (publicId, resourceType = 'image', deliveryType = 'authenticated') => {
  if (!publicId || deliveryType !== 'authenticated') return null;
  return cloudinary.url(publicId, {
    type: 'authenticated',
    resource_type: resourceType,
    sign_url: true,
    secure: true,
    expires_at: Math.floor(Date.now() / 1000) + SIGNED_URL_TTL_SECONDS,
  });
};

// Return a plain copy of a Note/ResumeReview with a fresh signed fileUrl when
// the file is private; legacy public records keep their stored URL.
// Storage internals (publicId, resourceType, deliveryType) never
// leave the server: the client needs only the signed URL, and a
// leaked publicId is a permanent handle to a private document.
exports.withSignedFileUrl = (doc) => {
  if (!doc) return doc;
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  const signed = exports.getSignedUrl(obj.publicId, obj.resourceType || 'image', obj.deliveryType);
  if (signed) obj.fileUrl = signed;
  delete obj.publicId;
  delete obj.resourceType;
  delete obj.deliveryType;
  return obj;
};

exports.uploadFile = (buffer, folder, filename) => {
  const upload = new Promise((resolve, reject) => {
    const resourceType = resourceTypeFor(filename);
    const publicId = crypto.randomUUID();
    const stream = cloudinary.uploader.upload_stream(
      {
        resource_type: resourceType,
        folder,
        public_id: publicId,
        overwrite: false,
        type: 'authenticated',
        access_mode: 'authenticated',
        timeout: UPLOAD_TIMEOUT_MS,
      },
      (error, result) => {
        if (error) {
          logger.error('cloudinary_service_log', { message: '[cloudinaryService] Upload stream error:', error: error.message });
          return reject(error);
        }
        resolve({
          url: exports.getSignedUrl(result.public_id, resourceType, 'authenticated'),
          publicId: result.public_id,
          resourceType,
          deliveryType: 'authenticated',
        });
      }
    );
    stream.on('error', reject);
    stream.end(buffer);
  });
  return withStorageTimeout(upload, UPLOAD_TIMEOUT_MS, 'upload');
};

exports.deleteFile = async (publicId, resourceType, deliveryType) => {
  if (!publicId) return;
  const type = resourceType || (publicId.includes('.') ? 'raw' : 'image');
  await withStorageTimeout(
    cloudinary.uploader.destroy(publicId, {
      resource_type: type,
      type: deliveryType === 'authenticated' ? 'authenticated' : 'upload',
      timeout: DELETE_TIMEOUT_MS,
    }),
    DELETE_TIMEOUT_MS,
    'delete'
  );
};
