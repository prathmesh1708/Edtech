/**
 * Turn a folder the admin picked into an ordered upload plan.
 *
 * The folder import's premise is that the admin has already split the book:
 * each PDF in the folder is one chapter, and a sub-folder of PDFs is one
 * chapter's topics. This module decides only *which file is what, and in what
 * order* — it never decides what anything is called.
 *
 * Titles come from the server, which reads them out of each PDF and falls back
 * to the filename. There is deliberately no title cleaning here: an earlier
 * build shipped a client-side copy of the server's title rules and it drifted,
 * so the rule now is that naming logic lives in exactly one place. The single
 * exception is a chapter formed from a sub-folder, which has no PDF of its own
 * for the server to read: its folder name is passed through verbatim and the
 * panel flags it, so the admin renames it rather than trusting a guess.
 */

/** Natural order, so `10` sorts after `9` rather than after `1`. */
export const naturalCompare = (a, b) =>
  String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });

const isPdf = (name) => /\.pdf$/i.test(String(name || ''));

const segmentsOf = (file) => {
  // webkitRelativePath is 'folder/sub/file.pdf'; a plain file has none.
  const raw = String(file?.webkitRelativePath || file?.name || '');
  return raw.split('/').filter(Boolean);
};

/**
 * `files` is whatever a folder picker yielded. Returns:
 *   { folderName, chapters: [{ relativePath, name, ordinal, topics }], skipped }
 * where `relativePath` is null for a chapter that is only a container for its
 * topics, and `skipped` names every file that was not a PDF.
 */
export function planFolderUpload(files) {
  const all = Array.from(files || []);
  const skipped = [];
  const pdfs = [];

  for (const file of all) {
    const segments = segmentsOf(file);
    const name = segments[segments.length - 1] || '';
    if (!isPdf(name)) {
      skipped.push(name);
      continue;
    }
    pdfs.push({ file, segments, name, relativePath: segments.join('/') });
  }

  const folderName = segmentsOf(all[0])[0] || '';

  // Group by the segment directly under the picked folder. Anything deeper is
  // flattened into that group: a third level is not a third level of syllabus.
  const groups = new Map();
  for (const entry of pdfs) {
    const key = entry.segments.length > 2 ? entry.segments[1] : '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }

  const chapters = [];

  for (const entry of (groups.get('') || []).sort((a, b) => naturalCompare(a.name, b.name))) {
    // sortKey is the segment directly under the picked folder, so a loose PDF and
    // a sub-folder chapter are compared like with like. Sorting a full path against
    // a bare folder name put sub-folders first regardless of their number.
    chapters.push({
      relativePath: entry.relativePath, name: entry.name, file: entry.file, sortKey: entry.name, topics: []
    });
  }

  for (const [folder, entries] of groups) {
    if (folder === '') continue;
    const sorted = entries.slice().sort((a, b) => naturalCompare(a.name, b.name));
    // A PDF named like its folder is that chapter's own document; the rest are topics.
    const ownIndex = sorted.findIndex((e) => e.name.replace(/\.pdf$/i, '') === folder);
    const own = ownIndex >= 0 ? sorted[ownIndex] : null;
    const topics = sorted.filter((_, i) => i !== ownIndex);
    chapters.push({
      relativePath: own ? own.relativePath : null,
      name: own ? own.name : folder,
      file: own ? own.file : null,
      sortKey: folder,
      topics: topics.map((t) => ({ relativePath: t.relativePath, name: t.name, file: t.file }))
    });
  }

  chapters.sort((a, b) => naturalCompare(a.sortKey, b.sortKey));
  chapters.forEach((chapter, i) => {
    chapter.ordinal = i;
  });

  return { folderName, chapters, skipped };
}

export default planFolderUpload;
