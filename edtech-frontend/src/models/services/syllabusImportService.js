/**
 * Client for the PDF chapter-import endpoints. Neither call saves anything:
 * `analyze` stores the uploaded file and reads its structure, `preview-merge`
 * computes (but does not persist) what the syllabus would become.
 *
 * The factory takes the HTTP client so the logic can be tested without the
 * real axios instance, which needs a browser/Vite environment to load.
 */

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

    /** @returns {Promise<{classification: object, merged: object[]}>} */
    previewMerge(syllabusId, analysis, removeMissingKeys = []) {
      return call('/syllabus-import/preview-merge', { syllabusId, analysis, removeMissingKeys });
    }
  };
};

// The shared axios instance reads import.meta.env, so load it on first use only.
const lazyHttp = {
  post: async (...args) => (await import('./api')).default.post(...args)
};

const service = createSyllabusImportService(lazyHttp);

export const analyzePdf = service.analyzePdf;
export const previewMerge = service.previewMerge;

export default service;
