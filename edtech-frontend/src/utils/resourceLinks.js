/**
 * Build the URL a student actually opens for a resource.
 *
 * A whole-subject PDF imported into the syllabus is attached to many chapters
 * at once: every chapter carries the same file URL and differs only by its
 * `pageStart`/`pageEnd`. Opening the bare URL would drop the student at page 1
 * of the book, so the `#page=N` fragment (honoured by browsers' built-in PDF
 * viewers) is what makes a per-chapter link meaningful. A viewer that ignores
 * the fragment still opens the file, just at page 1.
 */

import { isSafeUrl, isUploadedFile, normalizeCategory, normalizeResource, resolveUploadUrl } from './resourceUtils.js';

export function resourceOpenUrl(resource) {
  if (!isSafeUrl(resource?.url)) return '';
  const url = resolveUploadUrl(resource.url);
  // An invalid page falls back to the plain URL: the file still opens, at page 1.
  const page = Number(resource.pageStart);
  if (!Number.isInteger(page) || page < 1) return url;
  // Drop any existing fragment so re-imports can never stack `#page=` values.
  const base = url.split('#')[0];
  return `${base}#page=${page}`;
}

/**
 * Link that saves the file instead of showing it. Only our own server can be asked
 * to do that; for a file hosted elsewhere this is '' and the caller offers "open".
 */
export function resourceDownloadUrl(resource) {
  const url = resource?.url;
  if (!isSafeUrl(url) || !isUploadedFile(url)) return '';
  return `${resolveUploadUrl(url).split(/[?#]/)[0]}?download=1`;
}

/**
 * Every file a student can download for a chapter: the chapter's own first, then
 * those attached to its topics. Takes the raw API rows.
 *
 * A file appears once. Topics of an imported chapter usually point at pages inside
 * the chapter's own PDF, and listing the same document once per topic would bury it.
 * The one exception is a file attached to the chapter in both PDF fields on purpose.
 */
export function collectChapterDownloads(chapter) {
  const files = [];
  const seen = new Set();

  const add = (rows, topicName) => {
    (Array.isArray(rows) ? rows : []).forEach((raw) => {
      const kind = String(raw?.type || '').toLowerCase();
      // A web link is not a file; normalizeResource would fold it into 'pdf'.
      if (kind === 'video' || kind === 'link' || !isSafeUrl(raw?.url)) return;
      const url = resolveUploadUrl(raw.url).split('#')[0];
      const inField = `${normalizeCategory(raw.category)} ${url}`;
      if (seen.has(topicName === null ? inField : url)) return;
      seen.add(url).add(inField);
      files.push({ ...normalizeResource(raw, files.length), topicName: topicName || '' });
    });
  };

  add(chapter?.resources, null);
  (Array.isArray(chapter?.topics) ? chapter.topics : []).forEach((t) => add(t?.resources, t?.name || ''));
  return files;
}
