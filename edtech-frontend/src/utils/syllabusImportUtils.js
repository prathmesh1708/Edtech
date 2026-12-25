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

/** Files the admin can move between "topic" and "question PDF"; the chapter's own PDF is not one. */
export const movableFiles = (ch) => [
  ...(ch.topics || [])
    .filter((t) => t.file?.url && t.file.url !== ch.file?.url && t.pageStart == null)
    .map((t) => ({ name: t.name, file: t.file, role: 'topic' })),
  ...(ch.questions || []).map((q) => ({ name: q.title, file: q.file, role: 'question' }))
];

/**
 * A detected chapter with the admin's edits applied. `edit` is
 * `{ title, pageStart, pageEnd, topicsText, roles }`, where `roles` maps a file url to
 * the 'topic' or 'question' the admin picked for it.
 */
export const applyChapterEdit = (ch, edit) => {
  if (!edit) return ch;
  const edited = {
    ...ch,
    title: edit.title ?? ch.title,
    pageStart: edit.pageStart ?? ch.pageStart,
    pageEnd: edit.pageEnd ?? ch.pageEnd,
    topics: edit.topicsText === undefined ? ch.topics : topicsFromText(edit.topicsText, ch.topics)
  };
  const moved = movableFiles(ch).filter((f) => (edit.roles?.[f.file.url] ?? f.role) !== f.role);
  if (!moved.length) return edited;

  const movedUrls = new Set(moved.map((f) => f.file.url));
  const to = (role) => moved.filter((f) => f.role !== role);
  return {
    ...edited,
    topics: [
      ...edited.topics.filter((t) => !movedUrls.has(t.file?.url)),
      ...to('topic').map((f) => ({ name: f.name, file: f.file }))
    ],
    questions: [
      ...(ch.questions || []).filter((q) => !movedUrls.has(q.file.url)),
      ...to('question').map((f) => ({ title: f.name, file: f.file }))
    ]
  };
};

/**
 * The analysis to send back to preview-merge: unticked chapters removed, the
 * admin's edits applied, everything else (including `file`) passed through.
 * `edits` is keyed by chapter importKey; see `applyChapterEdit` for one entry's shape.
 */
export const buildEditedAnalysis = (analysis, edits, excludedKeys) => ({
  ...analysis,
  chapters: analysis.chapters
    .filter((ch) => !excludedKeys.has(ch.importKey))
    .map((ch) => applyChapterEdit(ch, edits[ch.importKey]))
});
