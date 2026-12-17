/**
 * Pure helpers for the "Import from PDF" review panel, kept out of the JSX so
 * they can be unit-tested. The merge itself is never done here: the panel only
 * edits the detected analysis and the server's preview-merge computes the result.
 */

/** Plain-language source line for the panel header. `caution` marks results to double-check. */
export const describeSource = (detectedBy, confidence) => {
  switch (detectedBy) {
    case 'outline':
      return { label: "Read from the PDF's bookmarks", caution: confidence === 'low' };
    case 'toc':
      return { label: 'Read from the table of contents', caution: confidence === 'low' };
    case 'ai':
      return { label: 'Detected by AI — please check carefully', caution: true };
    default:
      return {
        label: 'No chapters were detected in this PDF. You can add chapters by hand instead.',
        caution: true
      };
  }
};

/**
 * Mirror of the server's `buildMatchKey` (edtech-backend/utils/chapterStructure.js).
 * The server identifies a chapter to remove by this key, so the two must agree.
 */
export const matchKey = (title) => {
  const clean = (text) =>
    text
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/(?<!\d)\.|\.(?!\d)|[^\p{L}\p{N}\s.]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const raw = String(title ?? '');
  const stripped = clean(raw.replace(/^\s*(?:chapter|unit|lesson)\s*(?=\d)(?:\d+(?!\d|\.\d)\s*[:.\-–—]?\s*)?/i, ''));
  return stripped || clean(raw);
};

export const topicsToText = (topics) => (topics || []).map((t) => t.name).join('\n');

/** One topic per line. A topic whose name is unchanged keeps its detected page. */
export const topicsFromText = (text, originalTopics = []) => {
  const pages = new Map((originalTopics || []).map((t) => [t.name, t.pageStart ?? null]));
  return String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((name) => ({ name, pageStart: pages.get(name) ?? null }));
};

/** Returns a message for an invalid page range, or '' when it is fine (1-based, inclusive). */
export const rangeProblem = (pageStart, pageEnd, pageCount) => {
  const start = Number(pageStart);
  const end = Number(pageEnd);
  if (pageStart === '' || pageEnd === '' || !Number.isInteger(start) || !Number.isInteger(end)) {
    return 'Page numbers must be whole numbers.';
  }
  if (start < 1 || end > pageCount) return `Pages must be between 1 and ${pageCount}.`;
  if (start > end) return 'The first page cannot come after the last page.';
  return '';
};

/**
 * The analysis to send back to preview-merge: unticked chapters removed, the
 * admin's edits applied, everything else (including `file`) passed through.
 * `edits` is keyed by chapter importKey: `{ title, pageStart, pageEnd, topicsText }`.
 */
export const buildEditedAnalysis = (analysis, edits, excludedKeys) => ({
  ...analysis,
  chapters: analysis.chapters
    .filter((ch) => !excludedKeys.has(ch.importKey))
    .map((ch) => {
      const e = edits[ch.importKey];
      if (!e) return ch;
      return {
        ...ch,
        title: e.title ?? ch.title,
        pageStart: e.pageStart ?? ch.pageStart,
        pageEnd: e.pageEnd ?? ch.pageEnd,
        topics: e.topicsText === undefined ? ch.topics : topicsFromText(e.topicsText, ch.topics)
      };
    })
});
