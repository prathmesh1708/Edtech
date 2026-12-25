/**
 * Client for the PDF chapter-import endpoints. Neither call saves anything:
 * `analyze` stores the uploaded file and reads its structure, `preview-merge`
 * computes (but does not persist) what the syllabus would become.
 *
 * The factory takes the HTTP client so the logic can be tested without the
 * real axios instance, which needs a browser/Vite environment to load.
 */

import { planFolderUpload } from '../../utils/folderImport.js';

/** The server writes 400 messages for the admin; prefer them over axios' generic text. */
const messageOf = (err) => err?.response?.data?.message || err?.message || 'Request failed.';

export const createSyllabusImportService = (http) => {
  const call = async (...args) => {
    try {
      const { data } = await http.post(...args);
      return data;
    } catch (err) {
      throw new Error(messageOf(err));
    }
  };

  return {
    /**
     * @param {File} file
     * @param {(percent:number) => void} [onProgress]
     * @returns {Promise<object>} `{ pageCount, detectedBy, confidence, warnings, chapters, file }`
     */
    analyzePdf(file, onProgress) {
      const form = new FormData();
      form.append('file', file);
      return call('/syllabus-import/analyze', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 0, // a textbook upload plus parsing can far exceed the default timeout
        onUploadProgress: (e) => {
          if (onProgress && e.total) onProgress(Math.round((e.loaded * 100) / e.total));
        }
      });
    },

    /**
     * One PDF, one chapter. The server reads a title out of the document and
     * falls back to the filename, so no naming logic lives on this side.
     *
     * @returns {Promise<{title, titleSource, relativePath, importKey, file, category, matchName}>}
     *   `category` is 'question' for a question bank; `matchName` is the chapter its filename names.
     */
    analyzeFile(file, { relativePath, ordinal, signal }, onProgress) {
      const form = new FormData();
      form.append('file', file);
      form.append('relativePath', String(relativePath ?? ''));
      form.append('ordinal', String(ordinal ?? 0));
      return call('/syllabus-import/analyze-file', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 0,
        signal,
        onUploadProgress: (e) => {
          if (onProgress && e.total) onProgress(Math.round((e.loaded * 100) / e.total));
        }
      });
    },

    /**
     * Upload every PDF in a picked folder, one at a time, and assemble the same
     * `Analysis` shape the single-PDF path produces — so the review panel and the
     * merge need to know nothing about folders.
     *
     * Serial on purpose: a folder is many files and many seconds, and the admin
     * needs to see which one is in flight. A failed file is reported and skipped,
     * never fatal: one unreadable PDF must not cost them the other fourteen.
     *
     * A PDF the server recognises as a question bank becomes one of its chapter's
     * `questions` instead of a topic. Its chapter is the sub-folder it sits in or, in
     * a flat folder, the chapter whose filename matches.
     *
     * @param {FileList|File[]} fileList
     * @param {{onFileStart?:Function, onFileDone?:Function, signal?:AbortSignal}} [hooks]
     */
    async analyzeFolder(fileList, { onFileStart, onFileDone, signal } = {}) {
      const plan = planFolderUpload(fileList);
      const warnings = [];
      if (plan.skipped.length) {
        warnings.push(
          `${plan.skipped.length} file${plan.skipped.length === 1 ? '' : 's'} skipped (not a PDF): ${plan.skipped.join(', ')}.`
        );
      }

      const total =
        plan.chapters.filter((c) => c.file).length +
        plan.chapters.reduce((n, c) => n + c.topics.length, 0);
      let done = 0;

      const read = async (entry) => {
        if (signal?.aborted) throw new Error('Import cancelled.');
        try {
          onFileStart?.({ name: entry.name, done, total });
          const result = await this.analyzeFile(entry.file, {
            relativePath: entry.relativePath,
            ordinal: done,
            signal
          });
          done += 1;
          onFileDone?.({ name: entry.name, done, total });
          return result;
        } catch (err) {
          done += 1;
          warnings.push(`${entry.name} was skipped: ${err.message}`);
          onFileDone?.({ name: entry.name, done, total, failed: true });
          return null;
        }
      };

      const entries = [];
      for (const chapter of plan.chapters) {
        const own = chapter.file ? await read(chapter) : null;

        const questions = [];
        const studyFiles = [];
        for (const topic of chapter.topics) {
          const result = await read(topic);
          if (!result) continue;
          (result.category === 'question' ? questions : studyFiles).push(result);
        }

        // One study PDF beside question PDFs is the chapter itself, whatever it is named.
        const loneStudyFile =
          !chapter.file && questions.length > 0 && studyFiles.length === 1 ? studyFiles.pop() : null;
        const document = own || loneStudyFile;
        const topics = studyFiles.map((r) => ({ name: r.title, file: r.file }));

        // A chapter whose own PDF failed, with no topics either, has nothing left.
        if (!own && topics.length === 0 && questions.length === 0 && chapter.file) continue;

        // A flat folder has no sub-folder to give topics, so the chapter's own
        // document is asked for them: the server scans it and returns page
        // ranges within that file. Sub-folder topics win when both exist — the
        // admin split those files deliberately, and each has its own PDF.
        const inner =
          topics.length === 0 && document?.topics?.length
            ? document.topics.map((t) => ({
                name: t.name,
                pageStart: t.pageStart,
                pageEnd: t.pageEnd,
                file: document.file
              }))
            : topics;

        const entry = {
          // A container chapter has no document of its own for the server to read,
          // so its folder name stands in verbatim and the panel flags it as unread.
          title: own ? own.title : chapter.name,
          titleSource: own ? own.titleSource : 'filename',
          importKey: own ? own.importKey : `folder:${chapter.relativePath || chapter.name}`,
          pageStart: null,
          pageEnd: null,
          file: document ? document.file : null,
          topics: inner,
          questions: questions.map((r) => ({ title: r.title, file: r.file }))
        };
        const isLoose = chapter.topics.length === 0 && String(chapter.relativePath).split('/').length <= 2;
        entries.push({
          entry,
          name: chapter.name,
          matchName: own?.matchName || '',
          looseQuestion: isLoose && own?.category === 'question'
        });
      }

      // A flat folder says nothing about which chapter a question PDF belongs to, so it
      // goes by name. Without exactly one match it stays visible as its own chapter,
      // with a warning, rather than being attached to a guess.
      const chapters = [];
      for (const item of entries) {
        if (item.looseQuestion) {
          const owners = entries.filter((e) => !e.looseQuestion && e.matchName && e.matchName === item.matchName);
          if (owners.length === 1) {
            owners[0].entry.questions.push({ title: item.entry.title, file: item.entry.file });
            continue;
          }
          warnings.push(
            `${item.name} looks like a question PDF, but no single chapter matches its name, so it is listed as its own chapter.`
          );
        }
        chapters.push(item.entry);
      }

      return {
        detectedBy: 'folder',
        confidence: 'high',
        folderName: plan.folderName,
        pageCount: chapters.reduce((n, c) => n + (c.file?.pageCount || 0), 0),
        warnings,
        chapters
      };
    },

    /**
     * `chapters` is the merge base: the chapters currently in the admin's form,
     * unsaved edits included (spec §5 — "against what is already in the form").
     * Sent, the server does not load the stored document at all, so the preview
     * matches what the admin is looking at and a subject with no stored syllabus
     * yet (a built-in placeholder) imports like any other. Omitted, the server
     * falls back to the stored document.
     *
     * @returns {Promise<{classification: object, merged: object[]}>}
     */
    previewMerge(syllabusId, analysis, removeMissingKeys = [], chapters) {
      return call('/syllabus-import/preview-merge', {
        syllabusId,
        analysis,
        removeMissingKeys,
        // `[]` is meaningful (an empty form), so only a missing value is omitted.
        ...(Array.isArray(chapters) ? { chapters } : {})
      });
    }
  };
};

// The shared axios instance reads import.meta.env, so load it on first use only.
const lazyHttp = {
  post: async (...args) => (await import('./api')).default.post(...args)
};

const service = createSyllabusImportService(lazyHttp);

export const analyzePdf = service.analyzePdf;
export const analyzeFile = service.analyzeFile.bind(service);
export const analyzeFolder = service.analyzeFolder.bind(service);
export const previewMerge = service.previewMerge;

export default service;
