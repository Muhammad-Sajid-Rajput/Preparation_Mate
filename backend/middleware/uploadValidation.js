const multer = require('multer');
const path = require('path');
const quotaGuard = require('./quotaGuard');
const { hasPdfMagic } = require('../utils/pdfParser');

const ALLOWED_MAPPING = {
  pdf: {
    mime: ['application/pdf'],
    ext: ['.pdf'],
    maxSize: 20 * 1024 * 1024, // 20MB, matches the upload UI copy
    pdfOnly: true
  },
  resume: {
    mime: ['application/pdf'],
    ext: ['.pdf'],
    maxSize: 5 * 1024 * 1024, // 5MB, matches the upload UI copy
    pdfOnly: true
  },
  doc: {
    mime: [
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'text/plain'
    ],
    ext: ['.pdf', '.doc', '.docx', '.txt'],
    maxSize: 15 * 1024 * 1024 // 15MB
  },
  image: {
    mime: ['image/jpeg', 'image/png', 'image/webp'],
    ext: ['.jpg', '.jpeg', '.png', '.webp'],
    maxSize: 5 * 1024 * 1024 // 5MB
  }
};

const configFor = (type) => {
  const config = ALLOWED_MAPPING[type];
  if (!config) throw new Error(`Invalid upload configuration type: ${type}`);
  return config;
};

const maxSizeLabel = (config) => `${Math.round(config.maxSize / (1024 * 1024))} MB`;

/**
 * Generate a safe filename by replacing spaces and special characters.
 * @param {string} originalName
 * @returns {string} Safe filename
 */
const getSafeFilename = (originalName) => {
  if (!originalName) return `file_${Date.now()}`;
  const ext = path.extname(originalName);
  const base = path.basename(originalName, ext);
  const safeBase = base
    .replace(/[^a-zA-Z0-9]/g, '_') // Replace non-alphanumeric with underscore
    .replace(/_+/g, '_')           // Deduplicate consecutive underscores
    .substring(0, 100);            // Limit length
  return `${safeBase}${ext.toLowerCase()}`;
};

/**
 * Cheap checks that run before quotaGuard and before multer buffers
 * anything: the request must be multipart, and a declared Content-Length
 * already over the file limit (plus room for the other form fields) is
 * rejected as 413 without reading the body. Chunked bodies without a
 * length are still bounded by multer's own limit in validateUpload.
 */
const rejectOversizeUpload = (type) => {
  const config = configFor(type);
  return (req, res, next) => {
    const contentType = String(req.headers?.['content-type'] || '');
    if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
      return res.status(400).json({ success: false, error: 'Expected a file upload.' });
    }
    const declared = Number(req.headers?.['content-length']);
    if (Number.isFinite(declared) && declared > config.maxSize + 64 * 1024) {
      return res.status(413).json({
        success: false,
        error: `File is too large. Maximum size is ${maxSizeLabel(config)}.`
      });
    }
    next();
  };
};

/**
 * Reusable multer-based upload validation middleware creator.
 * Runs after quotaGuard on upload routes, so every rejection here
 * refunds the reserved unit (quotaGuard.refund is a no-op when nothing
 * was reserved and can never refund twice).
 * @param {string} type - 'pdf' | 'resume' | 'doc' | 'image'
 */
const validateUpload = (type) => {
  const config = configFor(type);

  const uploader = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.maxSize,
      files: 1,
      fields: 10,
      // Text fields are short (title, subject, role) except the resume
      // job description, which the service caps at 10000 characters.
      fieldSize: 32 * 1024,
      parts: 12
    },
    fileFilter: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const isMimeValid = config.mime.includes(file.mimetype);
      const isExtValid = config.ext.includes(ext);

      if (isMimeValid && isExtValid) {
        // Mutate originalname to be a safe name for downstream services
        file.originalname = getSafeFilename(file.originalname);
        cb(null, true);
      } else {
        cb(new Error(`Invalid file type. Allowed extensions: ${config.ext.join(', ')}`));
      }
    }
  });

  return (req, res, next) => {
    uploader.single('file')(req, res, async (err) => {
      const reject = async (status, error) => {
        await quotaGuard.refund(req);
        return res.status(status).json({ success: false, error });
      };
      if (err) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return reject(413, `File is too large. Maximum size is ${maxSizeLabel(config)}.`);
        }
        if (err.code === 'LIMIT_FIELD_VALUE') {
          return reject(413, 'A form field is too large.');
        }
        return reject(400, err.message);
      }
      // Extension and MIME type are client-supplied; check the bytes.
      if (config.pdfOnly && req.file && !hasPdfMagic(req.file.buffer)) {
        return reject(400, 'This file is not a valid PDF. Please upload a PDF file.');
      }
      if (req.file && req.file.buffer.length === 0) {
        return reject(400, 'The uploaded file is empty.');
      }
      next();
    });
  };
};

module.exports = {
  validateUpload,
  rejectOversizeUpload,
  getSafeFilename,
  ALLOWED_MAPPING
};
