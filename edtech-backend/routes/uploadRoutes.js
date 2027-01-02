import express from 'express';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { adminOnly } from '../middleware/authMiddleware.js';
import { refuseUnreachableUpload } from '../middleware/uploadGuard.js';

const router = express.Router();

/**
 * Local disk storage for chapter/topic study material.
 *
 * Files land in <backend>/uploads and are served read-only by server.js at
 * /api/uploads/<name> (and the older /uploads/<name>). Names are randomised, so an upload can never overwrite an
 * earlier one or escape the folder through a crafted filename.
 *
 * Resolved from this file, not process.cwd(): starting Node from another folder would
 * otherwise switch to a different, empty uploads folder and 404 every earlier file.
 */
export const UPLOAD_DIR = fileURLToPath(new URL('../uploads', import.meta.url));
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED = {
  pdf: ['application/pdf'],
  video: ['video/mp4', 'video/webm', 'video/ogg', 'video/quicktime', 'video/x-matroska']
};

const EXT = {
  'application/pdf': '.pdf',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/ogg': '.ogv',
  'video/quicktime': '.mov',
  'video/x-matroska': '.mkv'
};

// One size cap for every upload route; both multer instances share it.
const UPLOAD_LIMITS = { fileSize: Number(process.env.MAX_UPLOAD_MB || 200) * 1024 * 1024, files: 1 };

export const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = EXT[file.mimetype] || path.extname(file.originalname).toLowerCase().slice(0, 8);
    cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`);
  }
});

// `kind` arrives as a form field; multer parses fields in order, so read it from
// req.body only as a hint and fall back to accepting any allowed type.
const fileFilter = (req, file, cb) => {
  const kind = String(req.body?.kind || '').toLowerCase();
  const allowed = ALLOWED[kind] || [...ALLOWED.pdf, ...ALLOWED.video];
  if (allowed.includes(file.mimetype)) return cb(null, true);
  cb(new Error(`Unsupported file type: ${file.mimetype}`));
};

const upload = multer({
  storage,
  fileFilter,
  limits: UPLOAD_LIMITS
});

// Same storage and size cap, filter pinned to PDFs, for the syllabus importer.
export const pdfOnlyUpload = multer({
  storage,
  fileFilter: (req, file, cb) =>
    file.mimetype === 'application/pdf'
      ? cb(null, true)
      : cb(new Error(`Unsupported file type: ${file.mimetype}`)),
  limits: UPLOAD_LIMITS
});

/**
 * Absolute URL for the stored file, so the student app can load it cross-origin.
 *
 * Under /api on purpose: in production nginx forwards only /api to this server, so
 * a bare /uploads/<name> is answered with the web app's index.html, not the file.
 */
export const publicUrl = (req, filename) => {
  const base = (process.env.PUBLIC_API_URL || `${req.protocol}://${req.get('host')}`)
    .replace(/\/+$/, '')
    .replace(/\/api$/, '');
  return `${base}/api/uploads/${filename}`;
};

/**
 * Read-only file serving, CORS-open so the student app on another origin can use it.
 * `?download=1` asks the browser to save the file: a link's `download` attribute is
 * ignored cross-origin, so the server has to say it.
 */
export const serveUploads = express.static(UPLOAD_DIR, {
  maxAge: '7d',
  index: false,
  redirect: false,
  setHeaders: (res, filePath) => {
    res.set('Access-Control-Allow-Origin', '*');
    if (res.req.query?.download === '1') res.attachment(path.basename(filePath));
  }
});

// POST /api/uploads — multipart field `file`, optional field `kind` ('pdf' | 'video')
router.post('/', ...adminOnly, refuseUnreachableUpload, (req, res) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      const tooBig = err.code === 'LIMIT_FILE_SIZE';
      return res.status(tooBig ? 413 : 400).json({
        message: tooBig
          ? `File is too large (max ${process.env.MAX_UPLOAD_MB || 200} MB).`
          : err.message || 'Upload failed.'
      });
    }
    if (!req.file) return res.status(400).json({ message: 'No file received.' });

    const type = req.file.mimetype === 'application/pdf' ? 'pdf' : 'video';
    res.status(201).json({
      url: publicUrl(req, req.file.filename),
      type,
      filename: req.file.originalname,
      size: req.file.size
    });
  });
});

/**
 * Development only: a file uploaded on the live server exists only on that server's
 * disk, while the database (shared with it) holds the link. A developer's backend
 * therefore 404s every such View/Download. Send those to the live site instead, so
 * the student pages work locally without first copying 500 files across
 * (scripts/sync-uploads.sh copies them if you want them on disk).
 *
 * Never in production: there the file is either here or genuinely missing, and a
 * redirect out of the API would only hide that.
 */
export const fallbackToLiveUploads = (req, res, next) => {
  const origin = (process.env.UPLOADS_FALLBACK_ORIGIN
    || (process.env.NODE_ENV === 'production' ? '' : 'https://studywisely.in')).replace(/\/+$/, '');
  const name = path.basename(req.path);
  // Only a plain upload name, so the path can never walk out of the uploads folder.
  if (!origin || req.method !== 'GET' || !/^[\w.-]+$/.test(name) || name.startsWith('.')) return next();
  res.set('Access-Control-Allow-Origin', '*');
  return res.redirect(302, `${origin}/api/uploads/${encodeURIComponent(name)}${req.query?.download === '1' ? '?download=1' : ''}`);
};

// After the POST above; an unknown name falls through to the API's JSON 404.
router.use(serveUploads, fallbackToLiveUploads);

export default router;
