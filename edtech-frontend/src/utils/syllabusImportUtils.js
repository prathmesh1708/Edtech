/**
 * Pure helpers for the "Import from PDF" review panel, kept out of the JSX so
 * they can be unit-tested. The merge itself is never done here: the panel only
 * edits the detected analysis and the server's preview-merge computes the result.
 */

/** Plain-language source line for the panel header. `caution` marks results to double-check. */
export const describeSource = (detectedBy, confidence, { folderName = '', fileCount = 0 } = {}) => {
  switch (detectedBy) {
    case 'folder':
      // One file per chapter is not a guess, so this is the only source that is
      // never cautious — unless nothing was actually read.
      return {
        label: fileCount
          ? `Read from ${fileCount} file${fileCount === 1 ? '' : 's'}${folderName ? ` in ${folderName}` : ''}`
          : 'No PDFs were found in that folder. You can add chapters by hand instead.',
        caution: fileCount === 0
      };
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

export const topicsToText = (topics) => (topics || []).map((t) => t.name).join('\n');

/** One topic per line. A topic whose name is unchanged keeps its detected page. */
export const topicsFromText = (text, originalTopics = []) => {
  // Carry forward everything the admin cannot retype. A folder-imported topic owns
  // a PDF; rebuilding the list from the textarea without it meant that editing one
  // topic's name silently dropped every topic's file in that chapter.
  const kept = new Map(
    (originalTopics || []).map((t) => [
      t.name,
      { pageStart: t.pageStart ?? null, pageEnd: t.pageEnd ?? null, file: t.file ?? null }
    ])
  );
  return String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((name) => {
      const previous = kept.get(name);
      return {
        name,
        pageStart: previous?.pageStart ?? null,
        pageEnd: previous?.pageEnd ?? null,
        ...(previous?.file ? { file: previous.file } : {})
      };
    });
};

/** Returns a message for an invalid page range, or '' when it is fine (1-based, inclusive). */
export const rangeProblem = (pageStart, pageEnd, pageCount) => {
  // No range at all is valid: a folder-imported chapter IS its whole file, so
  // there is nothing to bound. Only a half-filled range is a mistake.
  const absent = (v) => v === null || v === undefined;
  if (absent(pageStart) && absent(pageEnd)) return '';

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
