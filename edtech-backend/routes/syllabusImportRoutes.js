import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'node:crypto';
import { adminOnly } from '../middleware/authMiddleware.js';
import { refuseUnreachableUpload } from '../middleware/uploadGuard.js';
import { pdfOnlyUpload, publicUrl, UPLOAD_DIR } from './uploadRoutes.js';
import { detectStructure, readChapterTitle, PdfReadError } from '../services/pdfStructureService.js';
import { classifyImport, applyImport } from '../utils/syllabusImportMerge.js';
import { buildImportKey, cleanFilenameTitle } from '../utils/chapterStructure.js';
import { categoryForImportedFile, chapterMatchName } from '../utils/resourceCategory.js';
import Syllabus from '../models/Syllabus.js';
import Subject from '../models/Subject.js';
import mongoose from 'mongoose';

/*
 * Both endpoints here are side-effect-free with respect to syllabus data:
 * nothing the admin does in the import dialog changes a syllabus until they
 * press the form's Save (which uses the existing PUT /api/syllabus/:id).
 * (analyze does store the uploaded PDF file, but never touches the database.)
 */

const maxPages = () => Number.parseInt(process.env.PDF_IMPORT_MAX_PAGES, 10) || 1500;

// User-facing copy: each sentence says what the admin should do next.
const READ_ERROR_MESSAGES = {
  password: () => 'This PDF is password-protected. Remove the password and upload it again.',
  corrupt: () => 'This file could not be read as a PDF.',
  'too-large': () =>
    `This PDF has more than ${maxPages()} pages, which is the import limit. Split it into smaller files and import them one at a time.`,
  timeout: () =>
    'Reading this PDF took too long. Try again, or upload a smaller or simpler file.'
};

/*
 * The merge base for a caller that sent no `chapters` of its own.
 *
 * Returns the stored chapters, or `[]` for a subject the admin can legitimately be
 * editing that has no stored `Syllabus` document yet — a synthesized placeholder
 * ('curated-<board>-<class>-<n>', padded into the admin list by `getSyllabuses`) or
 * a subject that so far exists only in Subject Management. `updateSyllabus` accepts
 * both of those ids and creates the document on first save, so 404-ing here after a
 * large upload and a parse — the panel's "Syllabus not found." with Apply disabled —
 * would turn a working subject into a dead end whose only workaround (press Save
 * once, then import) is undiscoverable.
 *
 * `[]`, not the placeholder's synthesized chapters: every detected chapter then
 * classifies as NEW, which is both correct and the safe side of the no-overwrite
 * guarantee.
 *
 * `null` means the id resolves to nothing at all — the only genuine 404.
 */
async function storedChaptersFor(syllabusId) {
  // Syllabus _id is a string (`sys-…`), not an ObjectId, so any string is a legal id.
  if (typeof syllabusId !== 'string' || !syllabusId) return null;
  // .lean(): the merge spreads and deep-compares chapters, so it needs plain
  // objects, not hydrated subdocuments (getters, ObjectId wrappers, internal
  // state). Lean also guarantees nothing here can be .save()d by accident.
  const syllabus = await Syllabus.findById(syllabusId).lean();
  if (syllabus) return syllabus.chapters || [];
  if (!mongoose.isValidObjectId(syllabusId)) return null;
  const subject = await Subject.findOne({ _id: syllabusId, isDeleted: false }).lean();
  return subject ? [] : null;
}

export const readErrorMessage = (reason) =>
  (READ_ERROR_MESSAGES[reason] || READ_ERROR_MESSAGES.corrupt)();

/** `detect` and `readTitle` are injectable so tests can force the failure modes a fixture cannot. */
export function createSyllabusImportRouter({ detect = detectStructure, readTitle = readChapterTitle } = {}) {
  const router = express.Router();

  // POST /api/syllabus-import/analyze — multipart field `file` (PDF)
  router.post('/analyze', ...adminOnly, refuseUnreachableUpload, (req, res) => {
    pdfOnlyUpload.single('file')(req, res, async (err) => {
      if (err) {
        const tooBig = err.code === 'LIMIT_FILE_SIZE';
        return res.status(tooBig ? 413 : 400).json({
          message: tooBig
            ? `File is too large (max ${process.env.MAX_UPLOAD_MB || 200} MB).`
            : err.message || 'Upload failed.'
        });
      }
      if (!req.file) return res.status(400).json({ message: 'No file received.' });

      const storedPath = path.join(UPLOAD_DIR, req.file.filename);
      try {
        const buffer = await fs.promises.readFile(storedPath);
        const fileHash = crypto.createHash('sha256').update(buffer).digest('hex');
        const analysis = await detect(buffer, { fileHash });
        // `file` goes last so server-computed values always win over the analysis.
        return res.json({
          ...analysis,
          file: {
            url: publicUrl(req, req.file.filename),
            filename: req.file.originalname,
            pageCount: analysis.pageCount,
            fileHash
          }
        });
      } catch (e) {
        // An unreadable PDF is not worth keeping on disk.
        await fs.promises.unlink(storedPath).catch(() => {});
        if (e instanceof PdfReadError) {
          return res.status(400).json({ message: readErrorMessage(e.reason), reason: e.reason });
        }
        console.error('syllabus import analyze failed:', e);
        return res.status(500).json({ message: 'Could not analyse this PDF.' });
      }
    });
  });

  /*
   * POST /api/syllabus-import/analyze-file — multipart `file` (PDF), plus form
   * fields `relativePath` and `ordinal`.
   *
   * One PDF, one chapter. Used by the folder import, where the admin has already
   * split the book and each file IS a chapter — so there is no chapter page range
   * to find, only a title to read and the chapter's own topics to scan for. Side-effect-free with respect to syllabus data, like
   * /analyze: it stores the file and reads it, and touches no database.
   *
   * `ordinal` is always 0 in the import key: each file has its own hash, so two
   * files can never collide on the key even when their titles match.
   */
  router.post('/analyze-file', ...adminOnly, refuseUnreachableUpload, (req, res) => {
    pdfOnlyUpload.single('file')(req, res, async (err) => {
      if (err) {
        const tooBig = err.code === 'LIMIT_FILE_SIZE';
        return res.status(tooBig ? 413 : 400).json({
          message: tooBig
            ? `File is too large (max ${process.env.MAX_UPLOAD_MB || 200} MB).`
            : err.message || 'Upload failed.'
        });
      }
      if (!req.file) return res.status(400).json({ message: 'No file received.' });

      const storedPath = path.join(UPLOAD_DIR, req.file.filename);
      try {
        const buffer = await fs.promises.readFile(storedPath);
        const fileHash = crypto.createHash('sha256').update(buffer).digest('hex');
        const read = await readTitle(buffer, { fileHash });

        // A readable PDF that simply says nothing about itself is not an error:
        // fall back to its filename and tell the panel the title was not read.
        const title = read.title || cleanFilenameTitle(req.file.originalname);
        const titleSource = read.title ? read.titleSource : 'filename';
        const relativePath = String(req.body?.relativePath || req.file.originalname);

        return res.json({
          title,
          titleSource,
          // Topics read out of this chapter's own pages. Page ranges are
          // relative to THIS file, which is the whole chapter, so they are a
          // valid slice for the resource the merge builds.
          topics: read.topics || [],
          topicsSource: read.topicsSource || '',
          relativePath,
          // Chapter PDF or question PDF, and the chapter name to pair a question PDF by.
          category: categoryForImportedFile({ relativePath, title }),
          matchName: chapterMatchName(req.file.originalname),
          importKey: buildImportKey(fileHash, title, 0),
          file: {
            url: publicUrl(req, req.file.filename),
            filename: req.file.originalname,
            pageCount: read.pageCount,
            fileHash
          }
        });
      } catch (e) {
        await fs.promises.unlink(storedPath).catch(() => {});
        if (e instanceof PdfReadError) {
          return res.status(400).json({ message: readErrorMessage(e.reason), reason: e.reason });
        }
        console.error('syllabus import analyze-file failed:', e);
        return res.status(500).json({ message: 'Could not read this PDF.' });
      }
    });
  });

  // POST /api/syllabus-import/preview-merge — { syllabusId, analysis, chapters?, removeMissingKeys? }
  router.post('/preview-merge', ...adminOnly, async (req, res) => {
    try {
      const { syllabusId, analysis, chapters: formChapters, removeMissingKeys = [] } = req.body || {};
      if (!analysis || !Array.isArray(analysis.chapters)) {
        return res.status(400).json({ message: 'An analysis with chapters is required.' });
      }
      // Two shapes arrive here. A single-PDF import shares one file across every
      // chapter, so `analysis.file` must be there. A folder import has no shared
      // file at all: each chapter carries its own, and a chapter formed from a
      // sub-folder carries none because it is only a container for its topics.
      // So the rule is per chapter, not per analysis: anything that claims a page
      // range is a slice of some document and needs one; a whole-file chapter does
      // not. Any file that IS supplied must be well formed either way.
      const wellFormed = (f) =>
        !!f && typeof f.url === 'string' && !!f.url && typeof f.fileHash === 'string' && !!f.fileHash;

      if (analysis.file !== undefined && analysis.file !== null && !wellFormed(analysis.file)) {
        return res.status(400).json({ message: 'analysis.file needs a url and a fileHash.' });
      }
      const badFile = analysis.chapters.find(
        (c) => c?.file !== undefined && c?.file !== null && !wellFormed(c.file)
      );
      if (badFile) {
        return res.status(400).json({
          message: `The file for "${badFile.title || 'a chapter'}" needs a url and a fileHash.`
        });
      }
      const badQuestions = analysis.chapters.find(
        (c) => c?.questions != null && !(Array.isArray(c.questions) && c.questions.every((q) => wellFormed(q?.file)))
      );
      if (badQuestions) {
        return res.status(400).json({
          message: `A question PDF for "${badQuestions.title || 'a chapter'}" needs a url and a fileHash.`
        });
      }
      const slicedWithoutFile = analysis.chapters.find(
        (c) => c?.pageStart != null && !wellFormed(c?.file) && !wellFormed(analysis.file)
      );
      if (slicedWithoutFile) {
        return res.status(400).json({ message: 'analysis.file with a url and fileHash is required.' });
      }
      if (!Array.isArray(removeMissingKeys)) {
        return res.status(400).json({ message: 'removeMissingKeys must be an array.' });
      }
      if (formChapters != null && !Array.isArray(formChapters)) {
        return res.status(400).json({ message: 'chapters must be an array.' });
      }

      const chapters = Array.isArray(formChapters)
        ? formChapters
        : await storedChaptersFor(syllabusId);
      if (chapters === null) return res.status(404).json({ message: 'Syllabus not found.' });

      res.json({
        classification: classifyImport(chapters, analysis),
        merged: applyImport(chapters, analysis, { file: analysis.file, removeMissingKeys })
      });
    } catch (e) {
      console.error('syllabus import preview-merge failed:', e);
      res.status(500).json({ message: 'Could not preview the import.' });
    }
  });

  return router;
}

export default createSyllabusImportRouter();
