const crypto = require('crypto');
const cloudinary = require('../../config/cloudinary');

// Uploaded notes and resumes are private user documents. New uploads use
// Cloudinary "authenticated" delivery with a random public ID, so the stored
// URL alone grants no access. Reads go through getSignedUrl(), which mints a
// short-lived signed URL for the authenticated owner request. Records created
// before this change have deliveryType 'public' (the schema default) and keep
// their stored fileUrl so old notes keep working; re-uploading makes them private.
const SIGNED_URL_TTL_SECONDS = 60 * 60;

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
exports.withSignedFileUrl = (doc) => {
  if (!doc) return doc;
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  const signed = exports.getSignedUrl(obj.publicId, obj.resourceType || 'image', obj.deliveryType);
  if (signed) obj.fileUrl = signed;
  return obj;
};

exports.uploadFile = (buffer, folder, filename) => {
  return new Promise((resolve, reject) => {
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
      },
      (error, result) => {
        if (error) {
          console.error('[cloudinaryService] Upload stream error:', error.message);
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
    stream.end(buffer);
  });
};

exports.deleteFile = async (publicId, resourceType, deliveryType) => {
  if (!publicId) return;
  const type = resourceType || (publicId.includes('.') ? 'raw' : 'image');
  await cloudinary.uploader.destroy(publicId, {
    resource_type: type,
    type: deliveryType === 'authenticated' ? 'authenticated' : 'upload',
  });
};
